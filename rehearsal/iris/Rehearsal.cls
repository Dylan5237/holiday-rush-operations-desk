Include %occStatus

/// One JSON request on stdin from the local operator bridge. No REST registration.
Class HolidayRushRehearsal.Rehearsal Extends %RegisteredObject
{
ClassMethod Exchange()
{
    If $Data(^HolidayRush.Shift("site")) {
        Write "{""status"":403,""body"":{""error"":{""code"":""LOCAL_DISABLED"",""message"":""Use the dedicated site.""}}}",!
        Quit
    }
    Read raw:5
    If ('$Test) || ($Length(raw)>20000) { Quit }
    Lock +^HolidayRush.SAM("gate"):15
    If '$Test { Quit }
    Set level = $TLevel
    Try {
        TStart
        Set reply = ..PythonExchange(raw)
        Set parsed = ##class(%DynamicObject).%FromJSON(reply)
        If parsed.status = 200 { TCommit } Else { TRollback 1 }
        Write reply,!
    } Catch ex {
        TRollback:$TLevel>level 1
        Write "{""status"":503,""body"":{""error"":{""code"":""REHEARSAL_UNAVAILABLE"",""message"":""Local SCO exercise unavailable""}}}",!
    }
    Lock -^HolidayRush.SAM("gate")
}

ClassMethod PythonExchange(raw As %String) As %String [ Language = python, Private ]
{
    import iris, sys
    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rehearsal.engine import exchange
    return exchange(raw)
}
}
