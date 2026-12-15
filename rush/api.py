import json
import re
import time
from datetime import date
from functools import lru_cache
from http import HTTPStatus
from urllib.parse import parse_qs

from .data import DATASET_VERSION, PICK_DAY, ROW_COUNTS, RULE_VERSION, SNAPSHOT, WAREHOUSE, RequestError, load_csv
from .dispatch import Dispatch
from .metrics import SupplierPerformance, warehouse_overview
from .weather import Weather, sco_weather_state
from .weather_production import production_stats


PREFIX = "/api/holiday-rush"
ORDER_ROUTE = re.compile(r"/dispatch/orders/([0-9a-fA-F-]{36})(/unlock-preview)?")
CHALLENGE_LOT = "258f96f8-0007-4008-9ec4-00623a2778ea"


def date_param(query, name, default=None):
    raw = query.get(name)
    if raw is None and default is not None:
        return default
    try:
        if not raw or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
            raise ValueError
        return date.fromisoformat(raw)
    except ValueError as error:
        raise RequestError("INVALID_DATE", f"{name} must be YYYY-MM-DD") from error


def int_param(query, name, default=None):
    raw = query.get(name)
    if raw is None and default is not None:
        return default
    if not raw or not re.fullmatch(r"\d{1,9}", raw):
        raise RequestError("INVALID_QUANTITY", f"{name} must be a non-negative whole number")
    return int(raw)


class Api:
    def __init__(self, tables, weather, source, count_issues=None):
        self.tables, self.weather, self.source = tables, weather, source
        self.count_issues = count_issues
        self.suppliers = SupplierPerformance(tables)
        self.dispatch = lru_cache(maxsize=12)(lambda day: Dispatch(tables, day))
        self._agent = None

    def agent_service(self):
        from .agent import AgentService
        if self._agent is None:
            from pathlib import Path
            from .agent import SqliteRateLimiter
            path = Path("/external/holiday-rush/agent-rate.sqlite3") if self.source == "sco" else Path(__file__).resolve().parent.parent / ".local" / "agent-rate.sqlite3"
            self._agent = AgentService(self, SqliteRateLimiter(path))
        return self._agent

    def dispatch_for(self, query):
        for key, expected in (
            ("datasetVersion", DATASET_VERSION), ("ruleVersion", RULE_VERSION),
            ("snapshotDate", SNAPSHOT.isoformat()), ("warehouseId", WAREHOUSE),
        ):
            if query.get(key, expected) != expected:
                raise RequestError("CONTEXT_CHANGED", "Reload the warehouse context before comparing results", 409)
        pick = date_param(query, "pickDay", PICK_DAY)
        if not SNAPSHOT <= pick <= date(2027, 1, 31):
            raise RequestError("INVALID_PICK_DAY", "Pick day must be within the planning horizon")
        return self.dispatch(pick)

    def receipt_for(self, dispatch, key, query):
        return dispatch.receipt(
            key, query.get("shipmentLineId"), query.get("sku"),
            date_param(query, "availableDate"), date_param(query, "expirationDate"),
        )

    def get(self, route, query):
        if route == "/health":
            return {"status": "ok", "source": self.source, "datasetVersion": DATASET_VERSION}
        if route == "/dispatch/joint":
            from .joint import choices
            return choices(self.dispatch_for(query))
        if route == "/partner/today":
            from .partner import build_today
            return build_today(self, date_param(query, "pickDay", PICK_DAY), query.get("weatherMode", "demo"))
        if route == "/agent/status":
            return self.agent_service().status()
        if route == "/weather/humidity":
            return self.weather.view(query.get("mode", "demo"))
        if route == "/weather/production":
            return production_stats() if self.source == "sco" else {"source": self.source}
        if route == "/dispatch/lot-hold":
            return self.dispatch_for(query).simulate_lot_hold(query.get("lotId"))
        if route == "/dispatch/challenge":
            dispatch = self.dispatch_for({**query, "pickDay": PICK_DAY.isoformat()})
            return {
                "caseId": "gingerbread-lot-hold", "seconds": 90, "readOnly": True,
                "context": dispatch.context(), "lot": dispatch.lot_details(CHALLENGE_LOT),
            }
        if route == "/suppliers/otd":
            detail = query.get("detail")
            if detail not in {None, "all"} or (detail == "all" and "supplierId" in query):
                raise RequestError("INVALID_DETAIL", "Use detail=all or filter by supplierId")
            return self.suppliers.report(
                query.get("basis", "committed"), query.get("supplierId"), all_shipments=detail == "all"
            )
        match = ORDER_ROUTE.fullmatch(route)
        if route in {"/dispatch/overview", "/inventory/fefo", "/dispatch/simulate", "/warehouse/overview"} or match:
            dispatch = self.dispatch_for(query)
            if route == "/dispatch/overview":
                return dispatch.overview()
            if route == "/inventory/fefo":
                lot_id = query.get("lotId")
                item = query.get("itemId", "PART004")
                if lot_id:
                    item = dispatch.lot_details(lot_id)["itemId"]
                report = dispatch.fefo(item)
                report["focusLotId"] = lot_id or None
                return report
            if route == "/warehouse/overview":
                report = warehouse_overview(dispatch, self.suppliers, self.tables)
                if self.count_issues:
                    report["stock"]["activeIssues"] = self.count_issues()
                return report
            if route == "/dispatch/simulate":
                key = query.get("orderId")
                return dispatch.simulate(
                    key, self.receipt_for(dispatch, key, query),
                    int_param(query, "extraQty"), int_param(query, "compareToExtra", 0),
                )
            key, unlock = match.groups()
            if not unlock:
                return dispatch.order(key)
            receipt = self.receipt_for(dispatch, key, query)
            return {"context": dispatch.context(), "target": dispatch.target(
                key, receipt, dispatch.baseline, dispatch.baseline_shortages
            )}
        raise RequestError("NOT_FOUND", "Endpoint was not found", 404)

    def post(self, route, body, client=None):
        started = time.perf_counter()
        if route == "/dispatch/joint":
            from .joint import decide
            return decide(self, body)
        if route == "/partner/artifact":
            from .partner import build_artifact
            return build_artifact(
                self, body.get("kind"), body.get("params") or {},
                body.get("pickDay"), body.get("weatherMode", "demo"),
            )
        service = self.agent_service()
        try:
            if route == "/agent/ask":
                result = service.ask(
                    body.get("question"), body.get("pickDay"), client,
                    session_id=body.get("sessionId"), weather_mode=body.get("weatherMode", "demo"),
                )
            elif route == "/agent/brief":
                result = service.brief(
                    body.get("pickDay"), client, weather_mode=body.get("weatherMode", "demo"),
                )
            elif route == "/partner/ask":
                from .partner import partner_ask
                result = partner_ask(
                    self, body.get("question"), body.get("pickDay"), body.get("weatherMode", "demo"),
                    body.get("sessionId"), body.get("focus"), client,
                )
            else:
                raise RequestError("NOT_FOUND", "Endpoint was not found", 404)
        except RequestError as error:
            service.record_metric(route, None, (time.perf_counter() - started) * 1000, error.code, body)
            raise
        service.record_metric(route, result, (time.perf_counter() - started) * 1000, request=body)
        return result

    def response(self, route, raw_query):
        if route.startswith(PREFIX + "/"):
            route = route[len(PREFIX):]
        try:
            params = parse_qs(raw_query, keep_blank_values=True, max_num_fields=30)
            if any(len(values) != 1 for values in params.values()):
                raise RequestError("DUPLICATE_PARAMETER", "Each input parameter may occur once")
            query = {key: values[0] for key, values in params.items()}
            return 200, self.get(route, query)
        except RequestError as error:
            return error.status, {"error": {"code": error.code, "message": str(error)}}
        except ValueError:
            return 500, {"error": {"code": "INVALID_DATA", "message": "Snapshot data could not be processed"}}

    def response_post(self, route, raw_body, client=None):
        if route.startswith(PREFIX + "/"):
            route = route[len(PREFIX):]
        try:
            if isinstance(raw_body, (bytes, bytearray)):
                raw_body = raw_body.decode("utf-8")
            if isinstance(raw_body, str):
                try:
                    body = json.loads(raw_body or "{}")
                except (ValueError, RecursionError) as exc:
                    raise RequestError("INVALID_JSON", "Request body must be valid JSON") from exc
            else:
                body = raw_body or {}
            if not isinstance(body, dict):
                raise RequestError("INVALID_BODY", "Request body must be a JSON object")
            return 200, self.post(route, body, client)
        except RequestError as error:
            return error.status, {"error": {"code": error.code, "message": str(error)}}
        except UnicodeDecodeError:
            return 400, {"error": {"code": "INVALID_JSON", "message": "Request body must be valid JSON"}}
        except ValueError:
            return 500, {"error": {"code": "INVALID_DATA", "message": "Snapshot data could not be processed"}}


def csv_api(folder, state):
    return Api(load_csv(folder), Weather(state), "official-csv")


@lru_cache(maxsize=1)
def sco_api():
    return read_sco()


def read_sco():
    from .sco_data import load_sco

    tables = load_sco()
    if any(len(tables.get(name, ())) != count for name, count in ROW_COUNTS.items()):
        raise ValueError("SCO does not contain the complete contest snapshot")
    return Api(
        tables, Weather(sco_weather_state()),
        "sco", active_sco_issues,
    )


def active_sco_issues():
    import iris

    rows = iris.sql.exec("SELECT COUNT(*) FROM SC_Data.Issue WHERE status = ?", "open")
    return int(next(iter(rows))[0])


def iris_response(route, query):
    status, body = sco_api().response(route, query)
    return f"{status} {HTTPStatus(status).phrase}\n" + json.dumps(body, ensure_ascii=True, separators=(",", ":"))

def iris_agent_response(route, raw_body, client):
    try:
        status, body = sco_api().response_post(route, raw_body, client)
    except Exception:
        status, body = 500, {
            "error": {"code": "AGENT_BACKEND_ERROR", "message": "The agent backend did not return a structured answer"}
        }
    return f"{status} {HTTPStatus(status).phrase}" + chr(10) + json.dumps(body, ensure_ascii=True, separators=(",", ":"))
