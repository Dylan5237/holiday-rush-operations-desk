Include %occStatus

Class HolidayRush.WeatherJob Extends %RegisteredObject
{

ClassMethod Run(mode As %String) As %String [ Language = python ]
{
    import json
    import iris
    import sys

    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rush.data import RequestError
    from rush.weather import ScoIssueWriter, Weather, classify, read_observations, sco_weather_state, time_at

    try:
        clock, observations = read_observations("demo" if mode in {"demo-missing", "demo-stale"} else mode)
    except RequestError as error:
        if error.code != "WEATHER_UNAVAILABLE":
            raise
        return json.dumps({"outcome": "unavailable", "issueId": None})
    if mode == "demo-missing":
        observations = []
    if mode == "demo-stale":
        clock = time_at("2026-12-14T22:01:00Z")
    state, _, recent = classify(clock, observations)
    issue_id = None
    if mode in {"live", "demo"}:
        poller = Weather(sco_weather_state(), ScoIssueWriter())
        issue_id = poller.ingest(mode, lambda _: (clock, observations))
    if state in {"missing", "stale"}:
        return json.dumps({"outcome": state, "issueId": None})
    latest = recent[-1]
    iris.cls("HolidayRush.WeatherJob").SaveMetric(
        mode, latest.at.isoformat(), latest.humidity, int(state == "high")
    )
    return json.dumps({"outcome": "processed", "issueId": issue_id})
}

ClassMethod SaveMetric(mode As %String, observedAt As %String, humidity As %Numeric, meets As %Boolean)
{
    Lock +^HolidayRushWeather:5
    If '$Test { Throw ##class(%Exception.General).%New("Humidity metric is busy") }
    Try {
        Set fact = ##class(HolidayRush.HumidityFact).%OpenId(mode)
        If '$IsObject(fact) {
            Set fact = ##class(HolidayRush.HumidityFact).%New()
            Set fact.SourceMode = mode
        }
        If (fact.ObservedAt = "") || (observedAt ] fact.ObservedAt) {
            Set fact.ObservedAt = observedAt
            Set fact.RelativeHumidity = humidity
            Set fact.InspectionThresholdMet = meets
            $$$ThrowOnError(fact.%Save())
        }
        $$$ThrowOnError(##class(%DeepSee.Utils).%BuildCube("HolidayRushHumidity", 0, 0))
    } Catch exception {
        Lock -^HolidayRushWeather
        Throw exception
    }
    Lock -^HolidayRushWeather
}

ClassMethod EnsureIssue(key As %String) As %String
{
    Set marker = "Inspect indoor humidity after outdoor signal ["_key_"]"
    Set issueId = ..IssueByMarker(marker)
    If issueId '= "" { Return issueId }

    New %response
    Set %response = ##class(%CSP.Response).%New()
    Set body = {
        "impactedObjectType": "Location",
        "impactedObjectId": "LOC-WARE-001",
        "status": "open",
        "severity": 2
    }
    Set body.uid = "HRH-"_$Translate(key, ":+", "__")
    Set body.description = marker
    Set response = ##class(SC.Core.API.Data.IssueApiImpl).CreateIssue(body)
    If (+%response.Status '= 201) && (+%response.Status '= 200) {
        Throw ##class(%Exception.General).%New("SCO issue creation failed")
    }
    Set issueId = ..IssueByMarker(marker)
    If issueId = "" { Throw ##class(%Exception.General).%New("SCO did not return an issue ID") }
    Return issueId
}

ClassMethod IssueByMarker(marker As %String) As %String [ Private ]
{
    Set statement = ##class(%SQL.Statement).%ExecDirect(, "SELECT TOP 1 uid FROM SC_Data.Issue WHERE description = ? AND impactedObjectId = ?", marker, "LOC-WARE-001")
    If statement.%SQLCODE < 0 { Throw ##class(%Exception.General).%New("SCO issue lookup failed") }
    If statement.%Next() { Return statement.%Get("uid") }
    Return ""
}

}
