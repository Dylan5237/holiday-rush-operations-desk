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
    Set status = ..RegisterKpi("HolidayRushOutdoorHumidity", directory_"outdoor-humidity.json")
    If $$$ISERR(status) { Return status }
    Return ..SetupDashboard()
}

ClassMethod SetupDashboard() As %Status
{
    If ##class(%DeepSee.Dashboard.Utils).%DashboardExists("HolidayRushWarehouse.dashboard") {
        Do ##class(%DeepSee.Dashboard.Utils).%DeleteDashboard("HolidayRushWarehouse.dashboard")
    }
    Set dashboard = ##class(%DeepSee.Dashboard.Definition).%New()
    Set dashboard.name = "HolidayRushWarehouse"
    Set dashboard.title = "Holiday Rush Warehouse Dashboard"
    Set dashboard.snapGrid = 1
    Set dashboard.gridCols = 12
    Set dashboard.gridRows = 8

    Set widget = ##class(%DeepSee.Dashboard.Widget).%New()
    Set widget.name = "supplierOtd"
    Set widget.title = "Supplier OTD"
    Set widget.type = "scoreCardWidget"
    Set widget.dataSource = "HolidayRushSupplierOTD"
    Set widget.homeColL = 0, widget.homeRowL = 0, widget.width = 520, widget.height = 220, widget.showToolbar = 1
    Do dashboard.widgets.Insert(widget)

    Set widget = ##class(%DeepSee.Dashboard.Widget).%New()
    Set widget.name = "outdoorHumidity"
    Set widget.title = "Outdoor Humidity"
    Set widget.type = "scoreCardWidget"
    Set widget.dataSource = "HolidayRushOutdoorHumidity"
    Set widget.homeColL = 6, widget.homeRowL = 0, widget.width = 520, widget.height = 220, widget.showToolbar = 1
    Do dashboard.widgets.Insert(widget)

    Set widget = ##class(%DeepSee.Dashboard.Widget).%New()
    Set widget.name = "supplierCube"
    Set widget.title = "Supplier Cube"
    Set widget.type = "pivot"
    Set widget.dataSource = "HolidayRushSupplier"
    Set widget.homeColL = 0, widget.homeRowL = 1, widget.width = 520, widget.height = 300, widget.showToolbar = 1
    Do dashboard.widgets.Insert(widget)

    Set widget = ##class(%DeepSee.Dashboard.Widget).%New()
    Set widget.name = "humidityCube"
    Set widget.title = "Humidity Cube"
    Set widget.type = "pivot"
    Set widget.dataSource = "HolidayRushHumidity"
    Set widget.homeColL = 6, widget.homeRowL = 1, widget.width = 520, widget.height = 300, widget.showToolbar = 1
    Do dashboard.widgets.Insert(widget)

    Set status = dashboard.%Save()
    If $$$ISERR(status) { Return status }
    Return $$$OK
}

ClassMethod DashboardEvidence() As %String
{
    Set out = {}
    Set dashboard = ##class(%DeepSee.Dashboard.Utils).%OpenDashboard("HolidayRushWarehouse.dashboard", .status)
    Do out.%Set("exists", $IsObject(dashboard))
    If '$IsObject(dashboard) {
        Do out.%Set("status", $System.Status.GetErrorText(status))
        Quit out.%ToJSON()
    }
    Do out.%Set("title", dashboard.title)
    Set widgets = []
    For i = 1:1:dashboard.widgets.Count() {
        Set widget = dashboard.widgets.GetAt(i)
        Do widgets.%Push({"name":(widget.name),"type":(widget.type),"dataSource":(widget.dataSource)})
    }
    Do out.%Set("widgets", widgets)
    Set rs = ##class(%DeepSee.ResultSet).%New()
    Set status = rs.%PrepareMDX("SELECT NON EMPTY [Outcome].[H1].[Outcome].Members ON 0 FROM [HolidayRushSupplier]")
    If $$$ISOK(status) { Set status = rs.%Execute() }
    Do out.%Set("supplierAxisSize", rs.%GetAxisSize(1))
    Set status = rs.%PrepareMDX("SELECT [Measures].[Humidity] ON 0 FROM [HolidayRushHumidity]")
    If $$$ISOK(status) { Set status = rs.%Execute() }
    Do out.%Set("humidityAxisSize", rs.%GetAxisSize(1))
    Quit out.%ToJSON()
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
