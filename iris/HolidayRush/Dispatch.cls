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
  <Route Url="/dispatch/joint" Method="GET" Call="JointOptions"/>
  <Route Url="/dispatch/joint" Method="POST" Call="JointDecision"/>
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
  <Route Url="/agent/status" Method="GET" Call="AgentStatus"/>
  <Route Url="/agent/brief" Method="POST" Call="AgentBrief"/>
  <Route Url="/agent/ask" Method="POST" Call="AgentAsk"/>
  <Route Url="/partner/today" Method="GET" Call="PartnerToday"/>
  <Route Url="/partner/artifact" Method="POST" Call="PartnerArtifact"/>
  <Route Url="/partner/ask" Method="POST" Call="PartnerAsk"/>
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

ClassMethod JointOptions() As %Status
{
    Return ..Render("/dispatch/joint")
}

ClassMethod JointDecision() As %Status
{
    Return ..RenderAgent("/dispatch/joint")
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

ClassMethod AgentStatus() As %Status
{
    Return ..Render("/agent/status")
}

ClassMethod AgentBrief() As %Status
{
    Return ..RenderAgent("/agent/brief")
}

ClassMethod AgentAsk() As %Status
{
    Return ..RenderAgent("/agent/ask")
}

ClassMethod PartnerToday() As %Status
{
    Return ..Render("/partner/today")
}

ClassMethod PartnerArtifact() As %Status
{
    Return ..RenderAgent("/partner/artifact")
}

ClassMethod PartnerAsk() As %Status
{
    Return ..RenderAgent("/partner/ask")
}

ClassMethod RenderAgent(route As %String) As %Status [ Private ]
{
    Set %response.ContentType = "application/json"
    Set %response.CharSet = "utf-8"
    Do %response.SetHeader("Cache-Control", "no-store")
    Try {
        Set body = ""
        If $IsObject(%request.Content) {
            Do %request.Content.Rewind()
            Set body = %request.Content.Read()
        } Else {
            Set body = %request.Content
        }
        Set client = $Get(%request.CgiEnvs("HTTP_X_REAL_IP"))
        If client = "" { Set client = $Get(%request.CgiEnvs("REMOTE_ADDR")) }
        Set result = ..PythonAgent(route, body, client)
        Set separator = $Find(result, $Char(10))
        Set %response.Status = $Extract(result, 1, separator-2)
        Write $Extract(result, separator, *)
    } Catch exception {
        Set %response.Status = "502 Bad Gateway"
        Write "{""error"":{""code"":""AGENT_BACKEND_ERROR"",""message"":""The agent backend did not return a structured answer""}}"
    }
    Return $$$OK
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

ClassMethod PythonAgent(route As %String, body As %String, client As %String) As %String(MAXLEN = 1048576) [ Language = python, Private ]
{
    import iris
    import sys

    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rush.api import iris_agent_response
    return iris_agent_response(route, body, client)
}

}
