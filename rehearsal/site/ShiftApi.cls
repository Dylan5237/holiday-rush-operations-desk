Include %occStatus

/// Optional, proxy-authenticated application. Never grant its role to the read-only API.
Class HolidayRushRehearsal.ShiftApi Extends %CSP.REST
{

Parameter UseSession = 0;
Parameter CONTENTTYPE = "application/json";
Parameter CHARSET = "utf-8";

XData UrlMap
{
<Routes>
  <Route Url="/exchange" Method="GET" Call="Status"/>
  <Route Url="/exchange" Method="POST" Call="Exchange"/>
</Routes>
}

/// Installation console only. Never interpolate a secret into a command or a session log.
ClassMethod Provision()
{
    Read line:5
    If '$Test { Quit }
    Try {
        Set config=##class(%DynamicObject).%FromJSON(line)
        Set s=..Install(config.origin,config.password)
        If $$$ISERR(s) {
            Write "PROVISION_FAILED ",$System.Status.GetErrorCodes(s),!
        } Else {
            Write "HANDOVER_CONFIGURED",!
        }
    } Catch ex {
        Write "PROVISION_FAILED ",ex.Code,!
    }
}

/// One dedicated installation per isolated database. The relay has no operator role outside this app.
ClassMethod Install(origin As %String, password As %String) As %Status [ Private ]
{
    New $Namespace
    If ($Namespace'="SC") || (origin'?1"https://"1.E) || ($Length(password)<40) {
        Return $$$ERROR($$$GeneralError,"Invalid handover installation")
    }
    If $Data(^HolidayRush.Shift("site")) {
        Return $$$ERROR($$$GeneralError,"Already initialized. Use the existing handover configuration.")
    }
    Set key=##class(%SYS.Python).Import("secrets")."token_hex"(32)
    Set $Namespace = "%SYS"
    Set path="/hr-shift", proxy="HRShiftRelay", marker="HRShiftClient", role="HRShiftOperator"
    If ##class(Security.Applications).Exists(path) || ##class(Security.Users).Exists(proxy) || ##class(Security.Roles).Exists(marker) || ##class(Security.Roles).Exists(role) {
        Return $$$ERROR($$$GeneralError,"Handover account or application already exists. Use a clean instance.")
    }
    Set s=##class(Security.Roles).Create(marker,"Private handover proxy identity","","")
    If $$$ISERR(s) { Return s }
    Set s=##class(Security.Roles).Create(role,"Exercise records and native scenario analysis","%DB_SC:RW","")
    If $$$ISERR(s) { Return s }
    // The 2026.1 SAM API uses SQL for template lookup and report reconstruction.
    // Leave inventory, orders, Issues and the anonymous desk's role unchanged.
    Set $Namespace="SC"
    For table="Template","ContextParameter","Impact","ImpactRule","Preprocessor","Transformation","TransformationRule","TransformationValidationRulesMapping","Validation","ValidationRule","ScenarioAnalysis","ScenarioImpactResultItem","ScenarioReportItem" {
        Set grant=##class(%SQL.Statement).%ExecDirect(,"GRANT SELECT ON SC_Core_Analytics_SAM_Data."_table_" TO HRShiftOperator")
        If grant.%SQLCODE<0 { Return $$$ERROR($$$GeneralError,"Cannot read SAM "_table) }
    }
    Set $Namespace="%SYS"
    Set account("Password")=password,account("Roles")=marker
    Set account("ChangePassword")=0,account("Enabled")=1,account("FullName")="Holiday Rush handover relay"
    Set s=##class(Security.Users).Create(proxy,.account)
    If $$$ISERR(s) { Return s }
    Set app("NameSpace")="SC",app("DispatchClass")="HolidayRushRehearsal.ShiftApi"
    Set app("AutheEnabled")=32,app("CSPZENEnabled")=1,app("UseCookies")=0,app("Enabled")=1
    Set app("MatchRoles")=marker_":HolidayRushRead:"_role
    Set s=##class(Security.Applications).Create(path,.app)
    If $$$ISERR(s) { Return s }
    Set $Namespace="SC"
    Set ^HolidayRush.Shift("site","key")=key
    Set ^HolidayRush.Shift("site","origin")=origin
    Return $$$OK
}

ClassMethod Allowed() As %Boolean [ Private ]
{
    Do %response.SetHeader("Cache-Control","private, no-store")
    Do %response.SetHeader("X-Content-Type-Options","nosniff")
    Set %response.ContentType="application/json"
    Return ($ZConvert($Username,"U")="HRSHIFTRELAY") && ($ListFind($ListFromString($Roles),"HRShiftOperator")>0) && ($Get(^HolidayRush.Shift("site","origin"))'="")
}

ClassMethod Deny() As %Status [ Private ]
{
    Set %response.Status="403 Forbidden"
    Write "{""error"":{""code"":""SHIFT_DENIED"",""message"":""Handover is unavailable.""}}"
    Return $$$OK
}

ClassMethod Status() As %Status
{
    If '..Allowed() { Return ..Deny() }
    Write "{""enabled"":true,""protocol"":""shift-v1""}"
    Return $$$OK
}

ClassMethod Exchange() As %Status
{
    If '..Allowed() { Return ..Deny() }
    If ($Get(%request.CgiEnvs("HTTP_ORIGIN"))'=^HolidayRush.Shift("site","origin")) || ($Get(%request.CgiEnvs("HTTP_X_HR_SHIFT"))'="1") {
        Return ..Deny()
    }
    If $ZConvert($Piece($Get(%request.CgiEnvs("CONTENT_TYPE")),";",1),"L")'="application/json" { Return ..Deny() }
    Set raw="",slot=$Get(%request.CgiEnvs("HTTP_X_HR_TAB")),address=$Get(%request.CgiEnvs("HTTP_X_REAL_IP"))
    If $IsObject(%request.Content) {
        Do %request.Content.Rewind()
        Set raw=%request.Content.Read(20001)
    } Else {
        Set raw=%request.Content
    }
    If ($Length(raw)>20000) || ($Length(slot)>32) || (address="") || ($Length(address)>64) { Return ..Deny() }
    Set cookie=%request.GetCookie("__Secure-HRShift"_slot)
    // site_api uses IRIS transactions for authorization and commit, never for the full ERP read.
    Try {
        Set result=##class(%DynamicObject).%FromJSON(..Process(raw,slot,cookie,address))
        Set %response.Status=result.status
        If (result.code=200) && result.%IsDefined("bind") {
            Do %response.SetCookie("__Secure-HRShift"_result.bind,result.cookie,result.expires,"/holiday-rush/api/holiday-rush/shift","",1,1,"Strict")
        }
        Write result.body.%ToJSON()
    } Catch ex {
        Set %response.Status="503 Service Unavailable"
        Write "{""error"":{""code"":""SHIFT_UNAVAILABLE"",""message"":""SCO could not verify the handover.""}}"
    }
    Return $$$OK
}

ClassMethod Process(raw As %String, slot As %String, cookie As %String, address As %String) As %String [ Private, Language = python ]
{
    import iris, sys
    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0,root)
    from rehearsal.site_api import exchange
    return exchange(raw,slot,cookie,address)
}
}
