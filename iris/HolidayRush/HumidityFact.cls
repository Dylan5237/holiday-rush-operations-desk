Class HolidayRush.HumidityFact Extends %Persistent
{

Property SourceMode As %String(MAXLEN = 12) [ Required ];
Property ObservedAt As %String(MAXLEN = 32) [ Required ];
Property RelativeHumidity As %Numeric(SCALE = 2) [ Required ];
Property InspectionThresholdMet As %Boolean [ InitialExpression = 0 ];

Index SourceIdentity On SourceMode [ IdKey, Unique ];

}
