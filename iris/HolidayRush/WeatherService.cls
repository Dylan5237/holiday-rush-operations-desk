Include (%occStatus, Ensemble)

Class HolidayRush.WeatherService Extends Ens.BusinessService
{

Parameter HOSTNAME = "HolidayRushWeatherPoll";

ClassMethod Configure() As %Status
{
    Set sc = ##class(Ens.Director).GetProductionStatus(.name, .state)
    Quit:$$$ISERR(sc) sc
    If name = "" { Quit $$$ERROR($$$GeneralError, "Start the SCO production before configuring the weather poll") }
    Set production = ##class(Ens.Config.Production).%OpenId(name)
    If '$IsObject(production) { Quit $$$ERROR($$$GeneralError, "Unable to open the SCO production") }
    Set item = production.FindItemByConfigName(..#HOSTNAME)
    If $IsObject(item) {
        If item.ClassName '= "HolidayRush.WeatherService" { Quit $$$ERROR($$$GeneralError, "Weather production host name is already in use") }
        Quit ##class(Ens.Director).UpdateProduction()
    }
    Set item = ##class(Ens.Config.Item).%New(), item.Name = ..#HOSTNAME
    Set item.ClassName = "HolidayRush.WeatherService", item.Enabled = 1, item.PoolSize = 0
    Do production.Items.Insert(item)
    Set sc = production.%Save()
    Quit:$$$ISERR(sc) sc
    Quit ##class(Ens.Director).UpdateProduction()
}

ClassMethod Poll(mode As %String) As %String
{
    $$$ThrowOnError(##class(Ens.Director).CreateBusinessService(..#HOSTNAME, .host))
    Set input = {"mode": (mode)}
    $$$ThrowOnError(host.ProcessInput(input, .output))
    Quit output.%ToJSON()
}

Method OnProcessInput(pInput As %RegisteredObject, Output pOutput As %RegisteredObject, ByRef pHint As %String) As %Status
{
    Set mode = pInput.mode
    If (mode '= "live") && (mode '= "demo") && (mode '= "demo-missing") && (mode '= "demo-stale") {
        Quit $$$ERROR($$$GeneralError, "Unknown weather polling input")
    }
    Set series = $Select(mode = "live": "live", 1: "replay")
    Try {
        Set pOutput = ##class(%DynamicObject).%FromJSON(##class(HolidayRush.WeatherJob).Run(mode))
    } Catch exception {
        Set pOutput = {"outcome": "processingFailed", "issueId": null}
    }
    Set event = "HolidayRushWeather|"_series_"|"_pOutput.outcome
    If pOutput.outcome = "processed" {
        $$$LOGINFO(event)
    } Else {
        $$$LOGERROR(event)
    }
    Quit $$$OK
}

ClassMethod SeedReplay() As %Status
{
    Set sc = $$$OK
    For i = 1:1:3 {
        Set mode = $List($ListBuild("demo-missing", "demo-stale", "demo"), i)
        Set expected = $List($ListBuild("missing", "stale", "processed"), i)
        Set event = "HolidayRushWeather|replay|"_expected
        Set rows = ##class(%SQL.Statement).%ExecDirect(, "SELECT COUNT(*) AS observed FROM HolidayRush.WeatherPollEvent WHERE Text = ?", event)
        If (rows.%SQLCODE < 0) || 'rows.%Next() {
            Set sc = $$$ERROR($$$GeneralError, "Could not read weather replay history")
            Quit
        }
        For n = rows.%Get("observed")+1:1:$Select(i=1:2,1:1) {
            Set result = ##class(%DynamicObject).%FromJSON(..Poll(mode))
            If result.outcome '= expected {
                Set sc = $$$ERROR($$$GeneralError, "Weather production replay returned an unexpected result")
                Quit
            }
        }
        Quit:$$$ISERR(sc)
    }
    Quit sc
}

}
