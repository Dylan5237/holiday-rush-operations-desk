Include %occStatus

Class HolidayRush.Dispatch Extends %CSP.REST
{

Parameter CHARSET = "utf-8";
Parameter CONTENTTYPE = "application/json";

XData UrlMap
{
<Routes>
  <Route Url="/health" Method="GET" Call="Health"/>
  <Route Url="/dispatch/overview" Method="GET" Call="DispatchOverview"/>
  <Route Url="/dispatch/orders/:orderId/unlock-preview" Method="GET" Call="UnlockPreview"/>
  <Route Url="/dispatch/orders/:orderId" Method="GET" Call="Order"/>
  <Route Url="/dispatch/simulate" Method="GET" Call="Simulate"/>
  <Route Url="/dispatch/lot-hold" Method="GET" Call="LotHold"/>
  <Route Url="/dispatch/challenge" Method="GET" Call="Challenge"/>
  <Route Url="/inventory/fefo" Method="GET" Call="Fefo"/>
  <Route Url="/suppliers/otd" Method="GET" Call="Suppliers"/>
  <Route Url="/weather/humidity" Method="GET" Call="Humidity"/>
  <Route Url="/weather/production" Method="GET" Call="WeatherProduction"/>
  <Route Url="/warehouse/overview" Method="GET" Call="WarehouseOverview"/>
</Routes>
}

ClassMethod Health() As %Status
{
    Return ..Render("/health")
}

ClassMethod DispatchOverview() As %Status
{
    Return ..Render("/dispatch/overview")
}

ClassMethod UnlockPreview(orderId As %String) As %Status
{
    Return ..Render("/dispatch/orders/"_orderId_"/unlock-preview")
}

ClassMethod Order(orderId As %String) As %Status
{
    Return ..Render("/dispatch/orders/"_orderId)
}

ClassMethod Simulate() As %Status
{
    Return ..Render("/dispatch/simulate")
}

ClassMethod LotHold() As %Status
{
    Return ..Render("/dispatch/lot-hold")
}

ClassMethod Challenge() As %Status
{
    Return ..Render("/dispatch/challenge")
}

ClassMethod Fefo() As %Status
{
    Return ..Render("/inventory/fefo")
}

ClassMethod Suppliers() As %Status
{
    Return ..Render("/suppliers/otd")
}

ClassMethod Humidity() As %Status
{
    Return ..Render("/weather/humidity")
}

ClassMethod WeatherProduction() As %Status
{
    Return ..Render("/weather/production")
}

ClassMethod WarehouseOverview() As %Status
{
    Return ..Render("/warehouse/overview")
}

ClassMethod Render(route As %String) As %Status [ Private ]
{
    Set %response.ContentType = "application/json"
    Set %response.CharSet = "utf-8"
    Do %response.SetHeader("Cache-Control", "no-store")
    Try {
        Set result = ..PythonResponse(route, %request.CgiEnvs("QUERY_STRING"))
        Set separator = $Find(result, $Char(10))
        Set %response.Status = $Extract(result, 1, separator-2)
        Write $Extract(result, separator, *)
    } Catch exception {
        Set %response.Status = "500 Internal Server Error"
        Write "{""error"":{""code"":""SCO_BACKEND_ERROR"",""message"":""The SCO backend could not load the contest snapshot""}}"
    }
    Return $$$OK
}

ClassMethod PythonResponse(route As %String, query As %String) As %String(MAXLEN = 1048576) [ Language = python, Private ]
{
    import iris
    import sys

    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rush.api import iris_response
    return iris_response(route, query)
}

}
