Include %occStatus

/// Installed only on a dedicated SCO exercise instance.
Class HolidayRushRehearsal.PromiseScenario Extends %RegisteredObject
{

Parameter TEMPLATE = "HolidayRushJointV2";

ClassMethod Install() As %Status
{
    Set body = ##class(%DynamicObject).%FromJSONFile(##class(HolidayRush.Install).AssetRoot()_"/rehearsal/iris/joint.template.json")
    If body.name '= ..#TEMPLATE { Return $$$ERROR($$$GeneralError, "Wrong rehearsal template") }
    Set old = ##class(SC.Core.Analytics.SAM.API.TemplateApiImpl).GetTemplateByName(..#TEMPLATE,.code)
    If code=200 {
        If '..Matches(body.%ToJSON(),old.%ToJSON()) {
            Return $$$ERROR($$$GeneralError, "Unexpected rehearsal template. Use a fresh exercise instance.")
        }
        Return $$$OK
    }
    Set created = ##class(SC.Core.Analytics.SAM.API.TemplateApiImpl).CreateTemplate(body,.code)
    If code '= 201 { Return $$$ERROR($$$GeneralError, "SCO template: "_created.%ToJSON()) }
    Return $$$OK
}

/// SCO adds IDs, versions and timestamps during registration.
ClassMethod Matches(expected As %String, actual As %String) As %Boolean [ Language = python, Private ]
{
    import json
    def matches(x, y):
        if isinstance(x, dict):
            return (isinstance(y, dict) and y.get("active", 1) == 1 and not y.get("callAction")
                    and not y.get("preprocessor")
                    and all(matches(v, y.get(k)) for k, v in x.items()))
        if isinstance(x, list):
            return isinstance(y, list) and len(x) == len(y) and all(matches(a, b) for a, b in zip(x, y))
        return x == y
    return matches(json.loads(expected), json.loads(actual))
}

ClassMethod Start(contexts As %String) As %String
{
    // Reject template drift. Only the installer may register a missing template.
    Set expected = ##class(%DynamicObject).%FromJSONFile(##class(HolidayRush.Install).AssetRoot()_"/rehearsal/iris/joint.template.json")
    Set template = ##class(SC.Core.Analytics.SAM.API.TemplateApiImpl).GetTemplateByName(..#TEMPLATE,.code)
    If (code '= 200) || ('..Matches(expected.%ToJSON(),template.%ToJSON())) {
        Throw ##class(%Exception.General).%New("SCO template changed")
    }
    Set body = {"templateName": (..#TEMPLATE), "contexts": (##class(%DynamicArray).%FromJSON(contexts))}
    Set analysis = ##class(SC.Core.Analytics.SAM.API.ScenarioAnalysisApiImpl).RunScenarioAnalysis(body,.code)
    If (code '= 200) || (analysis.uid = "") { Throw ##class(%Exception.General).%New("SCO did not queue the exercise") }
    Return analysis.uid
}

ClassMethod Report(uid As %String) As %String
{
    Set record = ##class(SC.Core.Analytics.SAM.API.ScenarioAnalysisApiImpl).GetScenarioAnalysisById(uid,.code)
    If (code '= 200) || (record.uid '= uid) || (record.templateName '= ..#TEMPLATE) {
        Throw ##class(%Exception.General).%New("SCO exercise is unavailable")
    }
    Return record.%ToJSON()
}

/// Recheck the actual shipment lines and change the held lot only in this SAM snapshot.
/// The two potential receipts are context adjustments, never postings to inventory.
ClassMethod Transform(ref As %String, quantity As %String, keepAll As %String, run As %DynamicObject, snapshot As SC.Core.Analytics.SAM.Data.Internal.Snapshot) As %Status
{
    Set raw = $Get(^HolidayRush.SAM("input",ref))
    If raw="" { Throw ##class(%Exception.General).%New("Missing exercise input") }
    Set input = ##class(%DynamicObject).%FromJSON(raw)
    For i=0,1 {
        Set line = input.lines.%Get(i)
        Set params = [(line.shipmentLineId)]
        Set rs = snapshot.Query("SELECT productId, quantityShipped FROM SC_Data.SupplyShipmentLine WHERE uid = ?",params)
        If (rs.%SQLCODE<0) || ('rs.%Next()) || (rs.%Get("productId")'=line.itemId) || (+rs.%Get("quantityShipped")'=line.capacity) {
            Throw ##class(%Exception.General).%New("Inbound shipment changed")
        }
    }
    If input.held'="" {
        Set params = [(input.held)]
        Set rs = snapshot.Query("SELECT quantity FROM SC_Data.ProductInventory WHERE uid = ?",params)
        If (rs.%SQLCODE<0) || ('rs.%Next()) || (+rs.%Get("quantity")'=input.heldUnits) {
            Throw ##class(%Exception.General).%New("Held inventory changed")
        }
        Set rs = snapshot.Query("UPDATE SC_Data.ProductInventory SET quantity = 0 WHERE uid = ?",params)
        If rs.%SQLCODE<0 { Throw ##class(%Exception.General).%New("Unable to simulate hold") }
    }
    Set rs = snapshot.Query("SELECT uid, productId, quantity, expirationDate FROM SC_Data.ProductInventory WHERE siteLocationId = ?",[(input.warehouse)])
    If rs.%SQLCODE<0 { Throw ##class(%Exception.General).%New("Unable to read scenario inventory") }
    Set lots = {}
    While rs.%Next() {
        // SAM 2026.1 uppercases the UID of the row touched by the simulated UPDATE.
        Set key = rs.%Get("uid")
        If $ZConvert(key,"U")=$ZConvert(input.held,"U") { Set key = input.held }
        If lots.%IsDefined(key) { Throw ##class(%Exception.General).%New("Duplicate lot in scenario") }
        Do lots.%Set(key,[(rs.%Get("productId")),(+rs.%Get("quantity")),($Extract(rs.%Get("expirationDate"),1,10))])
    }
    Set facts = ##class(%DynamicObject).%FromJSON(..Evaluate(raw,lots.%ToJSON(),quantity,keepAll))
    Do ##class(SC.Core.Analytics.SAM.Util.SAMLogger).LogInfo(run,snapshot.uid,"Checked whole orders "_facts.%ToJSON())
    Set it = facts.%GetIterator()
    While it.%GetNext(.key,.value) {
        $$$ThrowOnError(snapshot.AddContext("","",key,value))
    }
    Return $$$OK
}

ClassMethod Evaluate(raw As %String, lots As %String, quantity As %Integer, keepAll As %Boolean) As %String [ Language = python, Private ]
{
    import iris, sys, json
    root = iris.cls("HolidayRush.Install").AssetRoot()
    if root not in sys.path:
        sys.path.insert(0, root)
    from rehearsal.engine import evaluate
    return json.dumps(evaluate(json.loads(raw), json.loads(lots), int(quantity), bool(int(keepAll))))
}

ClassMethod Meets(acceptable As %String, run As %DynamicObject, snapshot As SC.Core.Analytics.SAM.Data.Internal.Snapshot) As %Boolean
{
    Return acceptable=1
}

ClassMethod Measure(value As %String, run As %DynamicObject, snapshot As SC.Core.Analytics.SAM.Data.Internal.Snapshot) As %String
{
    Return value
}

}
