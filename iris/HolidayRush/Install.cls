Include %occStatus

Class HolidayRush.Install Extends %RegisteredObject
{

ClassMethod AssetRoot() As %String
{
    If ##class(%File).Exists("/opt/holiday-rush/rush/api.py") { Return "/opt/holiday-rush" }
    Return ##class(%File).ManagerDirectory()_"holiday-rush"
}

ClassMethod RegisterApi() As %Status
{
    New $Namespace
    Set $Namespace = "%SYS"
    Set path = "/api/holiday-rush"
    Set role = "HolidayRushRead"
    If '##class(Security.Roles).Exists(role) {
        Set status = ##class(Security.Roles).Create(role, "Read the Holiday Rush SCO dataset", "%DB_SC:READ", "")
        If $$$ISERR(status) { Return status }
    }
    Set $Namespace = "SC"
    Set tables = $ListBuild("Location","Carrier","Customer","Supplier","Product","BOM","InventoryThreshold","ProductInventory","PurchaseOrder","PurchaseOrderLine","SalesOrder","SalesOrderLine","SalesShipment","SalesShipmentLine","SupplyShipment","SupplyShipmentLine","DemandPlan","Issue")
    For i = 1:1:$ListLength(tables) {
        Set table = $List(tables, i)
        Set grant = ##class(%SQL.Statement).%ExecDirect(, "GRANT SELECT ON SC_Data."_table_" TO HolidayRushRead")
        If grant.%SQLCODE < 0 { Return $$$ERROR($$$GeneralError, "Read access to "_table_": "_grant.%Message) }
    }
    Set view = ##class(%SQL.Statement).%ExecDirect(, "CREATE OR REPLACE VIEW HolidayRush.WeatherPollEvent AS SELECT Text,TimeLogged FROM Ens_Util.Log WHERE ConfigName='HolidayRushWeatherPoll' AND Text LIKE 'HolidayRushWeather|%'")
    If view.%SQLCODE < 0 { Return $$$ERROR($$$GeneralError, "Weather production view: "_view.%Message) }
    Set grant = ##class(%SQL.Statement).%ExecDirect(, "GRANT SELECT ON HolidayRush.WeatherPollEvent TO HolidayRushRead")
    If grant.%SQLCODE < 0 { Return $$$ERROR($$$GeneralError, "Read access to the weather production view: "_grant.%Message) }
    Set $Namespace = "%SYS"
    Set properties("NameSpace") = "SC"
    Set properties("DispatchClass") = "HolidayRush.Dispatch"
    Set properties("Enabled") = 1
    Set properties("AutheEnabled") = 64
    Set properties("MatchRoles") = ":"_role
    If ##class(Security.Applications).Exists(path) {
        Return ##class(Security.Applications).Modify(path, .properties)
    }
    Return ##class(Security.Applications).Create(path, .properties)
}

ClassMethod ImportData(folder As %String) As %String(MAXLEN = 1048576) [ Language = python ]
{
    import json
    import iris
    import sys

    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rush.install import install_snapshot
    return json.dumps(install_snapshot(folder))
}

ClassMethod SetupAnalytics() As %Status
{
    Set entryLevel = $TLevel
    Try {
        TStart
        Set facts = ..LoadSupplierFacts()
        If facts '= 1667 { Throw ##class(%Exception.General).%New("Supplier facts did not reconcile") }
        TCommit
    } Catch exception {
        TRollback:$TLevel>entryLevel 1
        Return exception.AsStatus()
    }
    Set status = ##class(%DeepSee.Utils).%BuildCube("HolidayRushSupplier", 0, 0)
    If $$$ISERR(status) { Return status }
    Set directory = ..AssetRoot()_"/iris/kpi/"
    Set status = ..RegisterKpi("HolidayRushSupplierOTD", directory_"supplier-otd.json")
    If $$$ISERR(status) { Return status }
    Return ..RegisterKpi("HolidayRushOutdoorHumidity", directory_"outdoor-humidity.json")
}

ClassMethod RegisterKpi(name As %String, path As %String) As %Status [ Private ]
{
    Set existing = ##class(%SQL.Statement).%ExecDirect(, "SELECT ID FROM SC_Core_Analytics_KPI.KpiDefinition WHERE name = ?", name)
    If existing.%SQLCODE < 0 { Return $$$ERROR($$$GeneralError, "SCO KPI lookup failed") }
    New %response
    Set %response = ##class(%CSP.Response).%New()
    Set definition = ##class(%DynamicObject).%FromJSONFile(path)
    If existing.%Next() {
        Set receipt = ##class(SC.Core.API.KPI.KpiApiImpl).UpdateKpiDefinition(name, definition)
    } Else {
        Set receipt = ##class(SC.Core.API.KPI.KpiApiImpl).CreateKpiDefinition(definition)
    }
    If ((+%response.Status '= 201) && (+%response.Status '= 200)) {
        If $IsObject(receipt) { Return $$$ERROR($$$GeneralError, receipt.%ToJSON()) }
        Return $$$ERROR($$$GeneralError, "SCO KPI creation failed")
    }
    Return $$$OK
}

ClassMethod LoadSupplierFacts() As %Integer [ Language = python, Private ]
{
    import iris
    import sys

    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rush.analytics import load_supplier_facts
    return load_supplier_facts()
}

}
