"""CrunchCo / Holiday Rush 的 SC_Data 数据装载与读取（IRIS Embedded Python）。

在 SC 命名空间内使用：
  import_dataset(folder)    写：把固定 17 个 CSV 导入原生 SC_Data 表
  load_sco()                读：按原 CSV 的 stem、表头、日期字符串返回
  dataset_manifest(folder)  只读：数据版本指纹（SHA-256）与逐文件行数
  validate_sco()            只读：目标表、列映射和行数回读

数据口径：
  * 固定模板 90f15b9 的 dataset，共 17 个 CSV、30,938 行；
  * BOM.csv 的 bomid 映射为 uid；DeliveryDate 映射为 deliveredDateTime
    （actualTimeOfArrival 在本快照中保持为空，与现场验证一致）；
  * 单位按原值保存（BOM 写 EACH，其余写 Each），比较时应忽略大小写；
  * 空单元格不写入，读回为 ""。

写约束：
  * 只 INSERT，不 UPDATE / DELETE / 覆盖同版本已有行；
  * 每张表一个事务，失败只回滚当前表，重跑只补缺失 uid；
  * 版本清单存 ^HolidayRush.Data("manifest")，不在 SC_Data 里建表；
  * 只使用 stdlib + IRIS 内置 iris。
"""

from __future__ import annotations

import csv
import datetime as _dt
import hashlib
import io
import json
import os
from decimal import Decimal, InvalidOperation

try:  # 宿主上做静态检查时没有 iris；真正调用时必须有
    import iris
except ImportError:  # pragma: no cover - 只在 IRIS 外发生
    iris = None


SCHEMA = "SC_Data"
MANIFEST_GLOBAL = "^HolidayRush.Data"
MANIFEST_KEY = "manifest"

# 固定模板 dataset 的逐文件行数（不含表头），用于识别官方快照。
KNOWN_ROWS = {
    "BOM.csv": 39,
    "carriers.csv": 3,
    "customers.csv": 10,
    "demandPlan.csv": 38,
    "inventoryThresholds.csv": 24,
    "locations.csv": 17,
    "productInventory.csv": 120,
    "products.csv": 24,
    "purchaseOrderLines.csv": 2974,
    "purchaseOrders.csv": 1510,
    "salesOrderLines.csv": 7161,
    "salesOrders.csv": 3620,
    "salesShipmentLines.csv": 6625,
    "salesShipments.csv": 4204,
    "suppliers.csv": 6,
    "supplyShipmentLines.csv": 2786,
    "supplyShipments.csv": 1777,
}
KNOWN_TOTAL = sum(KNOWN_ROWS.values())

TRUE_WORDS = {"1", "Y", "YES", "T", "TRUE", "ON"}
FALSE_WORDS = {"0", "N", "NO", "F", "FALSE", "OFF"}


# ---------------------------------------------------------------------------
# 表、CSV 表头与 SC_Data 存储列的显式映射
#
# 每组 mapping 都按原 CSV 的列顺序书写：(CSV 表头, 存储列, 类型)。
# 类型只影响空值处理和回读格式：
#   text / date / datetime / number / bool / ignored
# ignored 表示该 CSV 列在 SC_Data 没有对应列，导入时丢弃、读回为 ""。
# 载入顺序即依赖顺序：父表在前，明细和货运在后。
# ---------------------------------------------------------------------------
TABLE_SPECS = [
    {
        "stem": "locations",
        "file": "locations.csv",
        "table": "Location",
        "mappings": [
            ("ID", "uid", "text"),
            ("Name", "name", "text"),
            ("Type", "type", "text"),
            ("Status", "status", "text"),
            ("Street", "street", "text"),
            ("City", "city", "text"),
            ("State", "stateProvince", "text"),
            ("Country", "country", "text"),
            ("Zip", "postalCode", "text"),
            ("Coordinates", "coordinates", "text"),
        ],
    },
    {
        "stem": "carriers",
        "file": "carriers.csv",
        "table": "Carrier",
        "mappings": [
            ("ID", "uid", "text"),
            ("Name", "name", "text"),
            ("Type", "type", "text"),
            ("Status", "status", "text"),
        ],
    },
    {
        "stem": "customers",
        "file": "customers.csv",
        "table": "Customer",
        "mappings": [
            ("ID", "uid", "text"),
            ("Name", "name", "text"),
            ("Type", "type", "text"),
            ("Status", "status", "text"),
            ("PrimaryLocation", "primaryLocationId", "text"),
        ],
    },
    {
        "stem": "suppliers",
        "file": "suppliers.csv",
        "table": "Supplier",
        "mappings": [
            ("ID", "uid", "text"),
            ("Name", "name", "text"),
            ("Type", "type", "text"),
            ("Status", "status", "text"),
            ("PrimaryLocation", "primaryLocationId", "text"),
        ],
    },
    {
        "stem": "products",
        "file": "products.csv",
        "table": "Product",
        "mappings": [
            ("ID", "uid", "text"),
            ("Name", "name", "text"),
            ("Type", "type", "text"),
            ("Brand", "productBrand", "text"),
            ("Category", "productCategory", "text"),
            ("Family", "productFamily", "text"),
            ("ImageUrl", None, "ignored"),
        ],
    },
    {
        "stem": "BOM",
        "file": "BOM.csv",
        "table": "BOM",
        "mappings": [
            ("bomid", "uid", "text"),
            ("ProductId", "productId", "text"),
            ("ItemId", "itemId", "text"),
            ("Parent Item Id", "parentItemId", "text"),
            ("Quantity", "quantity", "number"),
            ("Unit of Measure", "unitOfMeasure", "text"),
            ("Is Alternate", "isAlternate", "bool"),
            ("SubstituteFor", "substituteFor", "text"),
        ],
    },
    {
        "stem": "inventoryThresholds",
        "file": "inventoryThresholds.csv",
        "table": "InventoryThreshold",
        "mappings": [
            ("id", "uid", "text"),
            ("LocationId", "siteLocationId", "text"),
            ("ProductId", "productId", "text"),
            ("UpperThreshold", "quantityUpperThreshold", "number"),
            ("LowerThreshold", "quantityLowerThreshold", "number"),
        ],
    },
    {
        "stem": "productInventory",
        "file": "productInventory.csv",
        "table": "ProductInventory",
        "mappings": [
            ("id", "uid", "text"),
            ("LocationId", "siteLocationId", "text"),
            ("ProductId", "productId", "text"),
            ("Quantity", "quantity", "number"),
            ("UoM", "quantityUom", "text"),
            ("ExpirationDate", "expirationDate", "datetime"),
        ],
    },
    {
        "stem": "purchaseOrders",
        "file": "purchaseOrders.csv",
        "table": "PurchaseOrder",
        "mappings": [
            ("ID", "uid", "text"),
            ("SupplierId", "supplierId", "text"),
            ("Status", "orderStatus", "text"),
            ("PlacedDate", "orderPlacedDate", "date"),
            ("ShipTo", "shipToLocationId", "text"),
            ("OrderValue", "orderValue", "number"),
            ("ValueCurrency", "orderCurrency", "text"),
            ("RequestShipDate", "requestedShipDate", "date"),
            ("RequestedDeliveryDate", "requestedDeliveryDate", "date"),
        ],
    },
    {
        "stem": "purchaseOrderLines",
        "file": "purchaseOrderLines.csv",
        "table": "PurchaseOrderLine",
        "mappings": [
            ("ID", "uid", "text"),
            ("OrderId", "purchaseOrderId", "text"),
            ("lineNumber", "lineNumber", "text"),
            ("ProductId", "productId", "text"),
            ("Quantity", "quantity", "number"),
            ("UoM", "unitOfMeasure", "text"),
            ("Status", "status", "text"),
            ("Value", "value", "number"),
            ("Currency", "valueCurrency", "text"),
        ],
    },
    {
        "stem": "salesOrders",
        "file": "salesOrders.csv",
        "table": "SalesOrder",
        "mappings": [
            ("ID", "uid", "text"),
            ("CustomerId", "customerId", "text"),
            ("Status", "orderStatus", "text"),
            ("Type", None, "ignored"),
            ("PlacedDate", "orderPlacedDate", "date"),
            ("ShipTo", "shipToLocationId", "text"),
            ("OrderValue", "orderValue", "number"),
            ("ValueCurrency", "orderCurrency", "text"),
            ("RequestShipDate", "requestedShipDate", "date"),
            ("RequestedDeliveryDate", "requestedDeliveryDate", "date"),
            ("CommittedShipDate", "committedShipDate", "date"),
            ("CommittedDeliveryDate", "committedDeliveryDate", "date"),
        ],
    },
    {
        "stem": "salesOrderLines",
        "file": "salesOrderLines.csv",
        "table": "SalesOrderLine",
        "mappings": [
            ("ID", "uid", "text"),
            ("OrderId", "salesOrderId", "text"),
            ("lineNumber", "lineNumber", "text"),
            ("ProductId", "productId", "text"),
            ("Quantity", "quantity", "number"),
            ("UoM", "unitOfMeasure", "text"),
            ("Status", "status", "text"),
            ("Value", "value", "number"),
            ("Currency", "valueCurrency", "text"),
        ],
    },
    {
        "stem": "salesShipments",
        "file": "salesShipments.csv",
        "table": "SalesShipment",
        "mappings": [
            ("ID", "uid", "text"),
            ("CustomerId", "customerId", "text"),
            ("Status", "status", "text"),
            ("CarrierID", "carrierId", "text"),
            ("OriginId", "originLocationId", "text"),
            ("DestinationId", "destinationLocationId", "text"),
            ("ShipDate", "actualShipDate", "datetime"),
            ("ETA", "estimatedTimeOfArrival", "datetime"),
            ("DeliveryDate", "deliveredDateTime", "datetime"),
            ("RequestedDeliveryDate", "requestedTimeOfArrival", "datetime"),
            ("CommittedDeliveryDate", "committedTimeOfArrival", "datetime"),
            ("TransportMode", "transportMode", "text"),
            ("LatestCoordinate", "latestCoordinate", "text"),
        ],
    },
    {
        "stem": "salesShipmentLines",
        "file": "salesShipmentLines.csv",
        "table": "SalesShipmentLine",
        "mappings": [
            ("ID", "uid", "text"),
            ("ShipmentId", "salesShipmentId", "text"),
            ("lineNumber", "lineNumber", "text"),
            ("OrderLineId", "salesOrderLineId", "text"),
            ("OrderId", "salesOrderId", "text"),
            ("OrderLineNumber", "salesOrderLineNumber", "text"),
            ("ProductId", "productId", "text"),
            ("Quantity", "quantityShipped", "number"),
            ("UoM", "unitOfMeasure", "text"),
        ],
    },
    {
        "stem": "supplyShipments",
        "file": "supplyShipments.csv",
        "table": "SupplyShipment",
        "mappings": [
            ("ID", "uid", "text"),
            ("SupplierId", "supplierId", "text"),
            ("Status", "status", "text"),
            ("CarrierID", "carrierId", "text"),
            ("OriginId", "originLocationId", "text"),
            ("DestinationId", "destinationLocationId", "text"),
            ("ShipDate", "actualShipDate", "datetime"),
            ("ETA", "estimatedTimeOfArrival", "datetime"),
            ("DeliveryDate", "deliveredDateTime", "datetime"),
            ("RequestedDeliveryDate", "requestedTimeOfArrival", "datetime"),
            ("CommittedDeliveryDate", "committedTimeOfArrival", "datetime"),
            ("TransportMode", "transportMode", "text"),
            ("LatestCoordinate", "latestCoordinate", "text"),
        ],
    },
    {
        "stem": "supplyShipmentLines",
        "file": "supplyShipmentLines.csv",
        "table": "SupplyShipmentLine",
        "mappings": [
            ("ID", "uid", "text"),
            ("ShipmentId", "supplyShipmentId", "text"),
            ("lineNumber", "lineNumber", "text"),
            ("OrderLineId", "purchaseOrderLineId", "text"),
            ("OrderId", "purchaseOrderId", "text"),
            ("OrderLineNumber", "purchaseOrderLineNumber", "text"),
            ("ProductId", "productId", "text"),
            ("Quantity", "quantityShipped", "number"),
            ("UoM", "unitOfMeasure", "text"),
        ],
    },
    {
        "stem": "demandPlan",
        "file": "demandPlan.csv",
        "table": "DemandPlan",
        "mappings": [
            ("ID", "uid", "text"),
            ("Product", "productId", "text"),
            ("Location", "locationId", "text"),
            ("StartDate", "startDate", "datetime"),
            ("PeriodLength", "timeFrameDays", "number"),
            ("Quantity", "quantity", "number"),
            ("QuantityUOM", "quantityUom", "text"),
        ],
    },
]

# 用于导入前的外键孤儿检查：子列 -> (父表, 父列)。
FOREIGN_KEYS = {
    "Customer": [("primaryLocationId", "Location", "uid")],
    "Supplier": [("primaryLocationId", "Location", "uid")],
    "BOM": [
        ("productId", "Product", "uid"),
        ("itemId", "Product", "uid"),
        ("parentItemId", "Product", "uid"),
        ("substituteFor", "BOM", "uid"),
    ],
    "InventoryThreshold": [
        ("siteLocationId", "Location", "uid"),
        ("productId", "Product", "uid"),
    ],
    "ProductInventory": [
        ("siteLocationId", "Location", "uid"),
        ("productId", "Product", "uid"),
    ],
    "PurchaseOrder": [
        ("supplierId", "Supplier", "uid"),
        ("shipToLocationId", "Location", "uid"),
    ],
    "PurchaseOrderLine": [
        ("purchaseOrderId", "PurchaseOrder", "uid"),
        ("productId", "Product", "uid"),
    ],
    "SalesOrder": [
        ("customerId", "Customer", "uid"),
        ("shipToLocationId", "Location", "uid"),
    ],
    "SalesOrderLine": [
        ("salesOrderId", "SalesOrder", "uid"),
        ("productId", "Product", "uid"),
    ],
    "SalesShipment": [
        ("customerId", "Customer", "uid"),
        ("carrierId", "Carrier", "uid"),
        ("originLocationId", "Location", "uid"),
        ("destinationLocationId", "Location", "uid"),
    ],
    "SalesShipmentLine": [
        ("salesShipmentId", "SalesShipment", "uid"),
        ("salesOrderLineId", "SalesOrderLine", "uid"),
        ("salesOrderId", "SalesOrder", "uid"),
        ("productId", "Product", "uid"),
    ],
    "SupplyShipment": [
        ("supplierId", "Supplier", "uid"),
        ("carrierId", "Carrier", "uid"),
        ("originLocationId", "Location", "uid"),
        ("destinationLocationId", "Location", "uid"),
    ],
    "SupplyShipmentLine": [
        ("supplyShipmentId", "SupplyShipment", "uid"),
        ("purchaseOrderLineId", "PurchaseOrderLine", "uid"),
        ("purchaseOrderId", "PurchaseOrder", "uid"),
        ("productId", "Product", "uid"),
    ],
    "DemandPlan": [("productId", "Product", "uid"), ("locationId", "Location", "uid")],
}


# ---------------------------------------------------------------------------
# 通用小工具
# ---------------------------------------------------------------------------


def _require_iris():
    if iris is None:
        raise RuntimeError(
            "sco_data.py 必须在 IRIS Embedded Python 中运行（无法 import iris）"
        )


def _q(identifier: str) -> str:
    """引用 SQL 标识符，避免保留字与大小写问题。"""
    return '"' + str(identifier).replace('"', '""') + '"'


def _headers(spec) -> list:
    return [mapping[0] for mapping in spec["mappings"]]


def _uid_header(spec) -> str:
    return next(mapping[0] for mapping in spec["mappings"] if mapping[1] == "uid")


def _is_empty(raw) -> bool:
    return raw is None or str(raw).strip() == ""


def _as_int(value) -> int:
    if value is None:
        return 0
    try:
        return int(value)
    except (TypeError, ValueError):
        try:
            return int(float(str(value)))
        except (TypeError, ValueError):
            return 0


def _yes(value) -> bool:
    return value is True or str(value).strip().upper() == "YES"


def _now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).replace(microsecond=0).isoformat()


def _canon_number(raw) -> str:
    text = str(raw).strip()
    if not text:
        return ""
    try:
        number = Decimal(text)
    except (InvalidOperation, ValueError):
        return text
    if not number.is_finite():
        return text
    if number == number.to_integral_value():
        return str(number.to_integral_value())
    return format(number.normalize(), "f")


def _numbers_equal(left, right) -> bool:
    """数值比较允许 CSV 生成器留下的浮点尾差；不做业务舍入。"""
    left_empty = _is_empty(left)
    right_empty = _is_empty(right)
    if left_empty or right_empty:
        return left_empty and right_empty
    try:
        a = Decimal(str(left).strip())
        b = Decimal(str(right).strip())
    except (InvalidOperation, ValueError):
        return str(left) == str(right)
    if a == b:
        return True
    scale = max(abs(a), abs(b), Decimal(1))
    return abs(a - b) <= Decimal("1e-9") * scale


def _date_str(value) -> str:
    if isinstance(value, _dt.datetime):
        return value.date().isoformat()
    if isinstance(value, _dt.date):
        return value.isoformat()
    text = str(value).strip().replace("T", " ")
    if len(text) >= 10 and text[4] == "-" and text[7] == "-":
        return text[:10]
    return text


def _datetime_str(value) -> str:
    if isinstance(value, _dt.datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, _dt.date):
        return value.isoformat() + " 00:00:00"
    text = str(value).strip().replace("T", " ")
    if len(text) >= 19 and text[4] == "-" and text[7] == "-":
        return text[:19]
    if len(text) == 10 and text[4] == "-" and text[7] == "-":
        return text + " 00:00:00"
    return text


def _format_out(value, kind: str) -> str:
    """数据库值 -> 供 load_sco 返回的字符串。"""
    if kind == "ignored":
        return ""
    if value is None:
        return ""
    if kind == "bool":
        return "YES" if str(value).strip().upper() in TRUE_WORDS else "NO"
    if kind == "date":
        return _date_str(value)
    if kind == "datetime":
        return _datetime_str(value)
    if kind == "number":
        return _canon_number(value)
    return str(value)


def _expected_out(raw, kind: str) -> str:
    """CSV 值 -> 回读应看到的字符串。"""
    if _is_empty(raw):
        return ""
    if kind == "ignored":
        return ""
    if kind == "bool":
        return "YES" if str(raw).strip().upper() in TRUE_WORDS else "NO"
    if kind == "date":
        return _date_str(raw)
    if kind == "datetime":
        return _datetime_str(raw)
    if kind == "number":
        return _canon_number(raw)
    return str(raw)


def _db_value(raw, kind: str):
    """CSV 值 -> INSERT 参数。空值不会走到这里。"""
    if kind == "bool":
        return 1 if str(raw).strip().upper() in TRUE_WORDS else 0
    if kind in ("number", "date", "datetime"):
        return str(raw).strip()
    return str(raw)


def _digest(values) -> str:
    hasher = hashlib.sha256()
    for value in sorted(values):
        hasher.update(str(value).encode("utf-8"))
        hasher.update(b"\0")
    return hasher.hexdigest()[:16]


# ---------------------------------------------------------------------------
# 读文件、表头校验、业务键去重
# ---------------------------------------------------------------------------


def _parse_csv_bytes(spec, raw: bytes) -> dict:
    result = {
        "dataRows": 0,
        "blankRows": 0,
        "rows": [],
        "duplicates": 0,
        "invalidRows": 0,
        "invalidExamples": [],
        "extraHeaders": [],
        "missingHeaders": [],
        "error": None,
    }
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        result["error"] = "不是 UTF-8 文本: %s" % exc
        return result

    reader = csv.reader(io.StringIO(text))
    try:
        header = next(reader)
    except StopIteration:
        result["error"] = "空文件（无表头）"
        return result

    index = {}
    for position, name in enumerate(header):
        key = name.strip().lower()
        if key and key not in index:
            index[key] = position

    wanted = [(mapping[0], mapping[0].strip().lower()) for mapping in spec["mappings"]]
    wanted_lower = {key for _, key in wanted}
    result["missingHeaders"] = [name for name, key in wanted if key not in index]
    result["extraHeaders"] = [
        name for name in header if name.strip() and name.strip().lower() not in wanted_lower
    ]
    if result["missingHeaders"]:
        result["error"] = "缺少表头: " + ", ".join(result["missingHeaders"])
        return result

    uid_header = _uid_header(spec)
    bool_headers = [
        (mapping[0], mapping[0].strip().lower())
        for mapping in spec["mappings"]
        if mapping[2] == "bool"
    ]
    seen = set()
    for line_number, cells in enumerate(reader, start=2):
        if not cells or all(not str(cell).strip() for cell in cells):
            result["blankRows"] += 1
            continue
        result["dataRows"] += 1
        if len(cells) < len(header):
            cells = cells + [""] * (len(header) - len(cells))

        values = {}
        for name, key in wanted:
            values[name] = cells[index[key]]
        uid = str(values[uid_header]).strip()
        if not uid:
            result["invalidRows"] += 1
            if len(result["invalidExamples"]) < 3:
                result["invalidExamples"].append(
                    {"line": line_number, "reason": "uid 为空"}
                )
            continue

        bad_bool = None
        for name, key in bool_headers:
            word = str(values[name]).strip().upper()
            if word and word not in TRUE_WORDS and word not in FALSE_WORDS:
                bad_bool = "%s=%s" % (name, values[name])
                break
        if bad_bool:
            result["invalidRows"] += 1
            if len(result["invalidExamples"]) < 3:
                result["invalidExamples"].append(
                    {"line": line_number, "reason": "无法识别的布尔值 " + bad_bool}
                )
            continue

        if uid in seen:
            result["duplicates"] += 1
            continue
        seen.add(uid)

        columns = {}
        for name, target, kind in spec["mappings"]:
            if target is not None:
                columns[target] = values[name]
        result["rows"].append(
            {"uid": uid, "values": values, "cols": columns, "line": line_number}
        )
    return result


def _scan_dataset(folder: str) -> dict:
    if not os.path.isdir(folder):
        raise ValueError("数据目录不存在: %s" % folder)

    names = os.listdir(folder)
    by_lower = {name.lower(): name for name in names}
    expected_files = [spec["file"] for spec in TABLE_SPECS]
    expected_lower = {name.lower() for name in expected_files}
    extra_csv = sorted(
        name
        for name in names
        if name.lower().endswith(".csv") and name.lower() not in expected_lower
    )

    files = {}
    parsed = {}
    missing = []
    total_rows = 0
    digests_in_order = []

    for spec in TABLE_SPECS:
        name = spec["file"]
        actual_name = name if name in names else by_lower.get(name.lower())
        if actual_name is None:
            missing.append(name)
            files[name] = {"sha256": None, "rows": None, "bytes": None}
            parsed[spec["table"]] = {
                "dataRows": 0,
                "rows": [],
                "duplicates": 0,
                "invalidRows": 0,
                "error": "文件不存在",
            }
            digests_in_order.append((name, ""))
            continue

        with open(os.path.join(folder, actual_name), "rb") as handle:
            raw = handle.read()
        digest = hashlib.sha256(raw).hexdigest()
        parsed_result = _parse_csv_bytes(spec, raw)
        files[name] = {
            "sha256": digest,
            "rows": parsed_result["dataRows"],
            "bytes": len(raw),
        }
        parsed[spec["table"]] = parsed_result
        total_rows += parsed_result["dataRows"]
        digests_in_order.append((name, digest))

    version_hasher = hashlib.sha256()
    for name, digest in digests_in_order:
        version_hasher.update(name.encode("utf-8"))
        version_hasher.update(b"\0")
        version_hasher.update(digest.encode("ascii"))
        version_hasher.update(b"\0")
    version = version_hasher.hexdigest()

    units = set()
    for spec in TABLE_SPECS:
        unit_headers = [
            mapping[0]
            for mapping in spec["mappings"]
            if mapping[1] in ("unitOfMeasure", "quantityUom")
        ]
        for row in parsed.get(spec["table"], {}).get("rows", []):
            for header in unit_headers:
                value = str(row["values"].get(header, "")).strip()
                if value:
                    units.add(value)

    return {
        "version": version,
        "files": files,
        "parsed": parsed,
        "missing": missing,
        "extraCsvFiles": extra_csv,
        "totalRows": total_rows,
        "unitSpellings": sorted(units),
    }


def _known_snapshot(scan: dict) -> bool:
    for name, expected in KNOWN_ROWS.items():
        info = scan["files"].get(name)
        if info is None or info.get("rows") != expected:
            return False
    return scan["totalRows"] == KNOWN_TOTAL


def _dataset_report(scan: dict) -> dict:
    present = sum(1 for info in scan["files"].values() if info.get("sha256"))
    parse_errors = {}
    for spec in TABLE_SPECS:
        error = scan["parsed"].get(spec["table"], {}).get("error")
        if error:
            parse_errors[spec["file"]] = error
    return {
        "version": scan["version"],
        "versionShort": scan["version"][:16],
        "complete": not scan["missing"] and not parse_errors,
        "fileCount": present,
        "expectedFileCount": len(TABLE_SPECS),
        "files": scan["files"],
        "parseErrors": parse_errors,
        "totalRows": scan["totalRows"],
        "expectedTotalRows": KNOWN_TOTAL,
        "knownSnapshot": _known_snapshot(scan),
        "unitSpellings": scan["unitSpellings"],
        "extraCsvFiles": scan["extraCsvFiles"],
        "manifestGlobal": '%s("%s")' % (MANIFEST_GLOBAL, MANIFEST_KEY),
    }


# ---------------------------------------------------------------------------
# 版本清单（global，不建表）
# ---------------------------------------------------------------------------


def _read_manifest():
    raw = iris.gref(MANIFEST_GLOBAL)[MANIFEST_KEY]
    if raw is None:
        return None
    try:
        value = json.loads(raw)
        if not isinstance(value, dict):
            raise ValueError("manifest 不是 JSON 对象")
        return value
    except Exception as exc:  # noqa: BLE001 - 损坏清单必须显式报告
        return {
            "_corrupt": True,
            "detail": "%s: %s" % (type(exc).__name__, exc),
            "raw": str(raw)[:200],
        }


def _write_manifest(manifest: dict):
    manifest["updatedAt"] = _now()
    iris.gref(MANIFEST_GLOBAL)[MANIFEST_KEY] = json.dumps(
        manifest, ensure_ascii=False, sort_keys=True
    )


# ---------------------------------------------------------------------------
# SC_Data 模式解析
# ---------------------------------------------------------------------------


def _resolve_schema() -> dict:
    _require_iris()
    statement = iris.sql.prepare(
        "SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_IDENTITY, IS_GENERATED, "
        "IS_UPDATABLE, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS "
        "WHERE TABLE_SCHEMA = ?"
    )
    rows = statement.execute(SCHEMA)

    found = {}
    for row in rows:
        table_name = str(row[0])
        column_name = str(row[1])
        entry = found.setdefault(
            table_name.lower(), {"name": table_name, "columns": {}}
        )
        entry["columns"][column_name.lower()] = {
            "name": column_name,
            "type": str(row[2] or "").lower(),
            "identity": _yes(row[3]),
            "generated": _yes(row[4]),
            "updatable": _yes(row[5]),
            "nullable": _yes(row[6]),
        }

    tables = {}
    missing_tables = []
    missing_columns = []
    invalid_columns = []
    for spec in TABLE_SPECS:
        table = spec["table"]
        info = found.get(table.lower())
        actual_table = info["name"] if info else table
        mappings = []
        if info is None:
            missing_tables.append(table)
        for header, target, kind in spec["mappings"]:
            if target is None:
                mappings.append((header, None, None, "ignored"))
                continue
            column = info["columns"].get(target.lower()) if info else None
            if column is None:
                missing_columns.append({"table": table, "column": target})
                mappings.append((header, target, None, kind))
                continue
            if column["identity"] or column["generated"] or not column["updatable"]:
                invalid_columns.append(
                    {
                        "table": table,
                        "column": column["name"],
                        "identity": column["identity"],
                        "generated": column["generated"],
                        "updatable": column["updatable"],
                    }
                )
            mappings.append((header, target, column["name"], kind))
        tables[table] = {
            "actual": actual_table,
            "columns": info["columns"] if info else {},
            "mappings": mappings,
        }

    return {
        "ok": not missing_tables and not missing_columns and not invalid_columns,
        "tables": tables,
        "missingTables": missing_tables,
        "missingColumns": missing_columns,
        "invalidColumns": invalid_columns,
    }


def _assert_schema_ready(schema: dict):
    if schema["ok"]:
        return
    details = []
    if schema["missingTables"]:
        details.append("缺表: " + ", ".join(schema["missingTables"]))
    if schema["missingColumns"]:
        details.append(
            "缺列: "
            + ", ".join(
                "%s.%s" % (item["table"], item["column"])
                for item in schema["missingColumns"]
            )
        )
    if schema["invalidColumns"]:
        details.append(
            "不可写列: "
            + ", ".join(
                "%s.%s" % (item["table"], item["column"])
                for item in schema["invalidColumns"]
            )
        )
    raise RuntimeError("SC_Data 模式不匹配: " + "; ".join(details))


# ---------------------------------------------------------------------------
# 数据库读取
# ---------------------------------------------------------------------------


def _count_rows(actual_table: str) -> int:
    rows = iris.sql.exec("SELECT COUNT(*) FROM %s.%s" % (SCHEMA, actual_table))
    for row in rows:
        return _as_int(row[0])
    return 0


def _table_uids(schema: dict, spec) -> set:
    info = schema["tables"][spec["table"]]
    uid_column = next(
        actual for _header, target, actual, _kind in info["mappings"] if target == "uid"
    )
    result = set()
    rows = iris.sql.exec(
        "SELECT %s FROM %s.%s" % (_q(uid_column), SCHEMA, info["actual"])
    )
    for row in rows:
        if row[0] is not None:
            result.add(str(row[0]).strip())
    return result


def _read_table(schema: dict, spec) -> list:
    info = schema["tables"][spec["table"]]
    select_list = []
    for header, target, actual, kind in info["mappings"]:
        if target is None:
            continue
        if actual is None:
            raise RuntimeError(
                "读取 %s 时缺少列 %s.%s" % (spec["table"], spec["table"], target)
            )
        expression = _q(actual)
        if kind == "number":
            expression = "CAST(%s AS VARCHAR(64))" % expression
        select_list.append((header, kind, expression))

    sql = "SELECT %s FROM %s.%s" % (
        ", ".join(item[2] for item in select_list),
        SCHEMA,
        info["actual"],
    )
    id_column = info["columns"].get("id")
    if id_column:
        sql += " ORDER BY %s" % _q(id_column["name"])

    result = []
    for row in iris.sql.exec(sql):
        record = {header: "" for header in _headers(spec)}
        for position, (header, kind, _expression) in enumerate(select_list):
            record[header] = _format_out(row[position], kind)
        result.append(record)
    return result


# ---------------------------------------------------------------------------
# 孤儿检查与写入
# ---------------------------------------------------------------------------


def _filter_orphans(parsed: dict):
    """按依赖顺序保留外键父值存在的行，返回保留行与孤儿统计。"""
    kept = {}
    kept_keys = {}
    report = {}

    for spec in TABLE_SPECS:
        table = spec["table"]
        rows = list(parsed.get(table, {}).get("rows", []))
        flags = [True] * len(rows)
        by_fk = {}
        examples = []

        for column, parent, parent_column in FOREIGN_KEYS.get(table, []):
            if parent == table:
                parent_keys = {row["uid"] for row in rows}
            else:
                if parent not in kept_keys:
                    raise RuntimeError(
                        "表顺序错误：%s 在父表 %s 之前处理" % (table, parent)
                    )
                parent_keys = kept_keys[parent]
            reason = "%s -> %s.%s" % (column, parent, parent_column)
            for index, row in enumerate(rows):
                if not flags[index]:
                    continue
                value = str(row["cols"].get(column, "")).strip()
                if value and value not in parent_keys:
                    flags[index] = False
                    by_fk[reason] = by_fk.get(reason, 0) + 1
                    if len(examples) < 5:
                        examples.append(
                            {"uid": row["uid"], "fk": column, "value": value}
                        )

        kept_rows = [row for row, flag in zip(rows, flags) if flag]
        kept[table] = kept_rows
        kept_keys[table] = {row["uid"] for row in kept_rows}
        report[table] = {
            "count": len(rows) - len(kept_rows),
            "byFk": by_fk,
            "examples": examples,
        }
    return kept, report


def _insert_sql(actual_table: str, columns) -> str:
    return "INSERT INTO %s.%s (%s) VALUES (%s)" % (
        SCHEMA,
        actual_table,
        ", ".join(_q(column) for column in columns),
        ", ".join("?" for _ in columns),
    )


class _InsertFailed(RuntimeError):
    def __init__(self, message, table, uid, line, sqlcode, skipped):
        super().__init__(message)
        self.table = table
        self.uid = uid
        self.line = line
        self.sqlcode = sqlcode
        self.skipped = skipped


def _insert_table(schema: dict, spec, rows) -> tuple:
    """把 rows 中尚不存在的 uid 写入一张表；返回 (inserted, skipped)。"""
    info = schema["tables"][spec["table"]]
    uid_column = next(
        actual for _header, target, actual, _kind in info["mappings"] if target == "uid"
    )
    existing = _table_uids(schema, spec)
    to_insert = [row for row in rows if row["uid"] not in existing]
    skipped = len(rows) - len(to_insert)
    if not to_insert:
        return 0, skipped

    groups = {}
    for row in to_insert:
        columns = []
        values = []
        for header, target, actual, kind in info["mappings"]:
            if target == "uid" or actual is None:
                continue
            raw = row["values"].get(header, "")
            if _is_empty(raw):
                continue
            columns.append(actual)
            values.append(_db_value(raw, kind))
        groups.setdefault(tuple(columns), []).append((row, values))

    iris.sql.exec("START TRANSACTION")
    inserted = 0
    try:
        for columns, items in groups.items():
            statement = iris.sql.prepare(_insert_sql(info["actual"], (uid_column,) + columns))
            for row, values in items:
                try:
                    statement.execute(row["uid"], *values)
                except Exception as exc:  # noqa: BLE001 - 逐行定位数据错误
                    raise _InsertFailed(
                        "%s uid=%s line=%s: SQLCODE %s %s"
                        % (
                            spec["table"],
                            row["uid"],
                            row["line"],
                            getattr(exc, "sqlcode", "?"),
                            getattr(exc, "message", str(exc)),
                        ),
                        spec["table"],
                        row["uid"],
                        row["line"],
                        getattr(exc, "sqlcode", None),
                        skipped,
                    ) from exc
                inserted += 1
        iris.sql.exec("COMMIT")
    except Exception:
        try:
            iris.sql.exec("ROLLBACK")
        except Exception:  # noqa: BLE001 - 回滚失败不能掩盖原始错误
            pass
        raise
    return inserted, skipped


def _compare_table(spec, expected_rows, actual_rows) -> dict:
    uid_header = _uid_header(spec)
    expected = {row["uid"]: row for row in expected_rows}
    actual = {row[uid_header]: row for row in actual_rows}
    expected_keys = set(expected)
    actual_keys = set(actual)
    missing = sorted(expected_keys - actual_keys)
    extra = sorted(actual_keys - expected_keys)
    shared = sorted(expected_keys & actual_keys)

    mismatch_rows = 0
    by_field = {}
    examples = []
    for uid in shared:
        expected_out = {
            header: _expected_out(expected[uid]["values"].get(header, ""), kind)
            for header, _target, kind in spec["mappings"]
        }
        diffs = []
        for header, _target, kind in spec["mappings"]:
            expected_value = expected_out[header]
            actual_value = actual[uid].get(header, "")
            if kind == "number":
                same = _numbers_equal(expected_value, actual_value)
            else:
                same = expected_value == actual_value
            if not same:
                diffs.append((header, expected_value, actual_value))
        if diffs:
            mismatch_rows += 1
            for header, expected_value, actual_value in diffs:
                by_field[header] = by_field.get(header, 0) + 1
                if len(examples) < 5:
                    examples.append(
                        {
                            "uid": uid,
                            "field": header,
                            "expected": expected_value,
                            "actual": actual_value,
                        }
                    )

    return {
        "readbackRows": len(actual_rows),
        "missingRows": len(missing),
        "extraRows": len(extra),
        "valueMismatchRows": mismatch_rows,
        "missingExamples": missing[:5],
        "extraExamples": extra[:5],
        "mismatchByField": by_field,
        "mismatchExamples": examples,
        "uidDigestExpected": _digest(expected_keys),
        "uidDigestActual": _digest(actual_keys),
    }


# ---------------------------------------------------------------------------
# 对外接口
# ---------------------------------------------------------------------------


def dataset_manifest(folder: str) -> dict:
    """只读：计算数据集版本指纹、逐文件 SHA-256 与行数。"""
    return _dataset_report(_scan_dataset(folder))


def validate_sco() -> dict:
    """只读：核对 SC_Data 目标表、列映射和每张表的当前行数。"""
    _require_iris()
    schema = _resolve_schema()
    tables = []
    total_rows = 0
    for spec in TABLE_SPECS:
        info = schema["tables"][spec["table"]]
        rows = None
        if info["columns"]:
            try:
                rows = _count_rows(info["actual"])
            except Exception:  # noqa: BLE001 - 校验接口要把缺表变成报告
                rows = None
        if rows:
            total_rows += rows
        tables.append(
            {
                "file": spec["file"],
                "stem": spec["stem"],
                "table": spec["table"],
                "rows": rows,
                "mapping": {
                    header: target
                    for header, target, actual, _kind in info["mappings"]
                    if target is not None and actual is not None
                },
                "ignoredHeaders": [
                    header
                    for header, target, _actual, _kind in info["mappings"]
                    if target is None
                ],
            }
        )
    return {
        "ok": schema["ok"],
        "schema": SCHEMA,
        "tables": tables,
        "totalRows": total_rows,
        "missingTables": schema["missingTables"],
        "missingColumns": schema["missingColumns"],
        "invalidColumns": schema["invalidColumns"],
    }


def load_sco() -> dict:
    """读：返回 {CSV stem: [原 CSV 表头组成的行字典]}，日期格式与 CSV 一致。"""
    _require_iris()
    schema = _resolve_schema()
    _assert_schema_ready(schema)
    result = {}
    for spec in TABLE_SPECS:
        result[spec["stem"]] = _read_table(schema, spec)
    return result


def import_dataset(folder: str) -> dict:
    """写：把固定 17 个 CSV 导入 SC_Data。仅由安装命令调用。"""
    _require_iris()
    try:
        scan = _scan_dataset(folder)
    except Exception as exc:  # noqa: BLE001 - 返回结构化失败
        return {
            "ok": False,
            "mode": "rejected",
            "folder": folder,
            "dataset": None,
            "tables": [],
            "totals": {},
            "warnings": [],
            "error": {
                "code": "DATASET_UNREADABLE",
                "message": str(exc),
                "details": {},
            },
        }

    dataset = _dataset_report(scan)
    problems = []
    if scan["missing"]:
        problems.append("缺少文件: " + ", ".join(scan["missing"]))
    for spec in TABLE_SPECS:
        error = scan["parsed"].get(spec["table"], {}).get("error")
        if error:
            problems.append("%s: %s" % (spec["file"], error))
    if problems:
        return {
            "ok": False,
            "mode": "rejected",
            "folder": folder,
            "dataset": dataset,
            "tables": [],
            "totals": {},
            "warnings": [],
            "error": {
                "code": "DATASET_INVALID",
                "message": "; ".join(problems),
                "details": {},
            },
        }

    schema = _resolve_schema()
    if not schema["ok"]:
        return {
            "ok": False,
            "mode": "rejected",
            "folder": folder,
            "dataset": dataset,
            "tables": [],
            "totals": {},
            "warnings": [],
            "error": {
                "code": "SCHEMA_MISMATCH",
                "message": "SC_Data 目标表或列不匹配",
                "details": {
                    "missingTables": schema["missingTables"],
                    "missingColumns": schema["missingColumns"],
                    "invalidColumns": schema["invalidColumns"],
                },
            },
        }

    counts = {}
    try:
        for spec in TABLE_SPECS:
            info = schema["tables"][spec["table"]]
            counts[spec["table"]] = _count_rows(info["actual"])
    except Exception as exc:  # noqa: BLE001
        return {
            "ok": False,
            "mode": "rejected",
            "folder": folder,
            "dataset": dataset,
            "tables": [],
            "totals": {},
            "warnings": [],
            "error": {
                "code": "COUNT_FAILED",
                "message": "无法读取 SC_Data 现有行数: %s" % exc,
                "details": {},
            },
        }
    existing_total = sum(counts.values())

    manifest = _read_manifest()
    if manifest is not None and manifest.get("_corrupt"):
        if existing_total:
            return {
                "ok": False,
                "mode": "rejected",
                "folder": folder,
                "dataset": dataset,
                "tables": [],
                "totals": {"existingRows": existing_total},
                "warnings": [],
                "error": {
                    "code": "MANIFEST_CORRUPT",
                    "message": "版本清单损坏且 SC_Data 已有数据，拒绝写入",
                    "details": {"manifest": manifest.get("detail")},
                },
            }
        manifest = None

    version = scan["version"]
    mode = "imported"
    if manifest is None:
        if existing_total:
            return _reject_non_empty(folder, dataset, counts, "TABLES_NOT_EMPTY",
                                     "SC_Data 已有数据，拒绝覆盖；请使用干净环境或明确的迁移步骤")
        manifest = {
            "format": 1,
            "version": version,
            "status": "importing",
            "folder": folder,
            "startedAt": _now(),
            "updatedAt": _now(),
            "completedAt": None,
            "files": {
                name: {"sha256": info.get("sha256"), "rows": info.get("rows")}
                for name, info in scan["files"].items()
            },
            "tables": {},
            "error": None,
        }
    elif manifest.get("version") == version:
        mode = "unchanged" if manifest.get("status") == "complete" else "resumed"
        if mode == "resumed":
            manifest["status"] = "importing"
            manifest["error"] = None
    else:
        if existing_total:
            return _reject_non_empty(
                folder,
                dataset,
                counts,
                "VERSION_CONFLICT",
                "SC_Data 已装有另一版本数据，拒绝覆盖；请使用干净环境或明确的迁移步骤",
                manifest_version=manifest.get("version"),
            )
        manifest = {
            "format": 1,
            "version": version,
            "status": "importing",
            "folder": folder,
            "startedAt": _now(),
            "updatedAt": _now(),
            "completedAt": None,
            "files": {
                name: {"sha256": info.get("sha256"), "rows": info.get("rows")}
                for name, info in scan["files"].items()
            },
            "tables": {},
            "error": None,
        }

    kept, orphan_report = _filter_orphans(scan["parsed"])

    if mode != "unchanged":
        manifest["tables"] = {
            spec["table"]: {
                "expected": len(kept[spec["table"]]),
                "inserted": manifest.get("tables", {}).get(spec["table"], {}).get(
                    "inserted", 0
                ),
            }
            for spec in TABLE_SPECS
        }
        try:
            _write_manifest(manifest)
        except Exception as exc:  # noqa: BLE001
            return {
                "ok": False,
                "mode": "rejected",
                "folder": folder,
                "dataset": dataset,
                "tables": [],
                "totals": {"existingRows": existing_total},
                "warnings": [],
                "error": {
                    "code": "MANIFEST_WRITE_FAILED",
                    "message": "无法写入版本清单: %s" % exc,
                    "details": {},
                },
            }

    stats = {}
    fatal_error = None
    if mode != "unchanged":
        for spec in TABLE_SPECS:
            table = spec["table"]
            try:
                inserted, skipped = _insert_table(schema, spec, kept[table])
            except _InsertFailed as exc:
                fatal_error = {
                    "code": "INSERT_FAILED",
                    "message": str(exc),
                    "details": {
                        "table": table,
                        "uid": exc.uid,
                        "line": exc.line,
                        "sqlcode": exc.sqlcode,
                    },
                }
                stats[table] = {"inserted": 0, "skipped": exc.skipped, "error": str(exc)}
                manifest["status"] = "failed"
                manifest["error"] = fatal_error
                try:
                    _write_manifest(manifest)
                except Exception:  # noqa: BLE001
                    pass
                break
            except Exception as exc:  # noqa: BLE001
                fatal_error = {
                    "code": "INSERT_FAILED",
                    "message": "%s: %s" % (table, exc),
                    "details": {"table": table, "sqlcode": getattr(exc, "sqlcode", None)},
                }
                stats[table] = {"inserted": 0, "skipped": 0, "error": str(exc)}
                manifest["status"] = "failed"
                manifest["error"] = fatal_error
                try:
                    _write_manifest(manifest)
                except Exception:  # noqa: BLE001
                    pass
                break
            stats[table] = {"inserted": inserted, "skipped": skipped, "error": None}
            manifest["tables"][table] = {
                "expected": len(kept[table]),
                "inserted": manifest["tables"].get(table, {}).get("inserted", 0)
                + inserted,
            }
            try:
                _write_manifest(manifest)
            except Exception as exc:  # noqa: BLE001
                fatal_error = {
                    "code": "MANIFEST_WRITE_FAILED",
                    "message": "导入中无法写入版本清单: %s" % exc,
                    "details": {"table": table},
                }
                manifest["status"] = "failed"
                manifest["error"] = fatal_error
                try:
                    _write_manifest(manifest)
                except Exception:  # noqa: BLE001
                    pass
                break
    else:
        for spec in TABLE_SPECS:
            stats[spec["table"]] = {
                "inserted": 0,
                "skipped": len(kept[spec["table"]]),
                "error": None,
            }

    for spec in TABLE_SPECS:
        stats.setdefault(
            spec["table"],
            {"inserted": 0, "skipped": 0, "error": None, "notAttempted": True},
        )

    if mode != "unchanged":
        if fatal_error is None:
            manifest["status"] = "complete"
            manifest["completedAt"] = _now()
            manifest["error"] = None
        try:
            _write_manifest(manifest)
        except Exception as exc:  # noqa: BLE001
            if fatal_error is None:
                fatal_error = {
                    "code": "MANIFEST_WRITE_FAILED",
                    "message": "无法写入完成状态: %s" % exc,
                    "details": {},
                }
                manifest["status"] = "failed"
                manifest["error"] = fatal_error

    table_reports = []
    warnings = []
    total_missing = 0
    total_extra = 0
    total_mismatch = 0
    try:
        for spec in TABLE_SPECS:
            table = spec["table"]
            expected_rows = kept[table]
            actual_rows = _read_table(schema, spec)
            comparison = _compare_table(spec, expected_rows, actual_rows)
            orphan = orphan_report.get(table, {"count": 0, "byFk": {}, "examples": []})
            stat = stats[table]
            total_missing += comparison["missingRows"]
            total_extra += comparison["extraRows"]
            total_mismatch += comparison["valueMismatchRows"]

            if stat.get("error"):
                status = "failed"
            elif comparison["missingRows"]:
                status = "incomplete"
            elif comparison["extraRows"] or comparison["valueMismatchRows"]:
                status = "verified_with_drift"
            else:
                status = "verified"

            entry = {
                "file": spec["file"],
                "stem": spec["stem"],
                "table": table,
                "csvRows": scan["parsed"].get(table, {}).get("dataRows", 0),
                "duplicates": scan["parsed"].get(table, {}).get("duplicates", 0),
                "invalidRows": scan["parsed"].get(table, {}).get("invalidRows", 0),
                "orphanRows": orphan["count"],
                "expectedRows": len(expected_rows),
                "existingRows": counts.get(table),
                "inserted": stat["inserted"],
                "skippedExisting": stat["skipped"],
                "readbackRows": comparison["readbackRows"],
                "missingRows": comparison["missingRows"],
                "extraRows": comparison["extraRows"],
                "valueMismatchRows": comparison["valueMismatchRows"],
                "uidDigestExpected": comparison["uidDigestExpected"],
                "uidDigestActual": comparison["uidDigestActual"],
                "mapping": {
                    header: target
                    for header, target, _actual, _kind in schema["tables"][table][
                        "mappings"
                    ]
                    if target is not None
                },
                "ignoredHeaders": [
                    header
                    for header, target, _actual, _kind in schema["tables"][table][
                        "mappings"
                    ]
                    if target is None
                ],
                "status": status,
            }
            if orphan["count"]:
                entry["orphanByFk"] = orphan["byFk"]
                entry["orphanExamples"] = orphan["examples"]
            if comparison["mismatchExamples"]:
                entry["valueMismatchExamples"] = comparison["mismatchExamples"]
            if comparison["missingExamples"]:
                entry["missingExamples"] = comparison["missingExamples"]
            if comparison["extraExamples"]:
                entry["extraExamples"] = comparison["extraExamples"]
            if stat.get("error"):
                entry["error"] = stat["error"]
            if stat.get("notAttempted"):
                entry["notAttempted"] = True
            table_reports.append(entry)
    except Exception as exc:  # noqa: BLE001
        fatal_error = fatal_error or {
            "code": "READBACK_FAILED",
            "message": "回读校验失败: %s" % exc,
            "details": {},
        }

    if len(scan["unitSpellings"]) > 1:
        warnings.append(
            "unitOfMeasure/quantityUom 存在多种写法 %s；按 CSV 原值保存，比较时应忽略大小写"
            % (scan["unitSpellings"],)
        )
    if total_mismatch and mode in ("resumed", "unchanged"):
        warnings.append(
            "已有 %d 行与 CSV 不一致（可能被修改），按要求未覆盖" % total_mismatch
        )
    if total_extra:
        warnings.append("库中存在 %d 行不属于本数据集，未删除" % total_extra)
    if not dataset["knownSnapshot"]:
        warnings.append(
            "行数与固定快照不一致（CSV 共 %d 行，文档快照为 %d 行）"
            % (scan["totalRows"], KNOWN_TOTAL)
        )
    if mode == "unchanged":
        warnings.append("同版本数据已完整装载，本次未写入")

    ok = fatal_error is None
    if total_missing:
        ok = False
    if mode == "imported" and (total_extra or total_mismatch):
        ok = False

    totals = {
        "csvRows": scan["totalRows"],
        "expectedRows": sum(len(kept[spec["table"]]) for spec in TABLE_SPECS),
        "inserted": sum(item["inserted"] for item in stats.values()),
        "skippedExisting": sum(item["skipped"] for item in stats.values()),
        "readbackRows": sum(item["readbackRows"] for item in table_reports),
        "missingRows": total_missing,
        "extraRows": total_extra,
        "valueMismatchRows": total_mismatch,
        "duplicateRows": sum(
            scan["parsed"].get(spec["table"], {}).get("duplicates", 0)
            for spec in TABLE_SPECS
        ),
        "invalidRows": sum(
            scan["parsed"].get(spec["table"], {}).get("invalidRows", 0)
            for spec in TABLE_SPECS
        ),
        "orphanRows": sum(item["count"] for item in orphan_report.values()),
    }

    return {
        "ok": ok,
        "mode": mode,
        "folder": folder,
        "dataset": dataset,
        "tables": table_reports,
        "totals": totals,
        "warnings": warnings,
        "manifest": {
            "version": manifest.get("version"),
            "status": manifest.get("status"),
            "startedAt": manifest.get("startedAt"),
            "completedAt": manifest.get("completedAt"),
        },
        "error": fatal_error,
    }


def _reject_non_empty(folder, dataset, counts, code, message, manifest_version=None):
    tables = []
    for spec in TABLE_SPECS:
        tables.append(
            {
                "file": spec["file"],
                "stem": spec["stem"],
                "table": spec["table"],
                "existingRows": counts.get(spec["table"], 0),
            }
        )
    details = {"existingRows": counts}
    if manifest_version is not None:
        details["manifestVersion"] = manifest_version
    return {
        "ok": False,
        "mode": "rejected",
        "folder": folder,
        "dataset": dataset,
        "tables": tables,
        "totals": {"existingRows": sum(counts.values())},
        "warnings": [],
        "error": {"code": code, "message": message, "details": details},
    }
