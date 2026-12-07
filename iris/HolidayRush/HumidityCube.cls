Class HolidayRush.HumidityCube Extends %DeepSee.CubeDefinition [ DependsOn = HolidayRush.HumidityFact ]
{

XData Cube [ XMLNamespace = "http://www.intersystems.com/deepsee" ]
{
<cube name="HolidayRushHumidity" displayName="Holiday Rush Outdoor Humidity" sourceClass="HolidayRush.HumidityFact">
  <measure name="Humidity" sourceProperty="RelativeHumidity" aggregate="MAX"/>
  <dimension name="Source">
    <hierarchy name="H1">
      <level name="Source" sourceProperty="SourceMode"/>
    </hierarchy>
  </dimension>
</cube>
}

}
