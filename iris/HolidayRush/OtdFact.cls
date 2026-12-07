Class HolidayRush.OtdFact Extends %Persistent
{

Property ShipmentKey As %String(MAXLEN = 100) [ Required ];
Property SupplierKey As %String(MAXLEN = 100) [ Required ];
Property Outcome As %String(MAXLEN = 10) [ Required ];

Index ShipmentIdentity On ShipmentKey [ Unique ];

}
