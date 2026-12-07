Class HolidayRush.SupplierCube Extends %DeepSee.CubeDefinition [ DependsOn = HolidayRush.OtdFact ]
{

XData Cube [ XMLNamespace = "http://www.intersystems.com/deepsee" ]
{
<cube name="HolidayRushSupplier" displayName="Holiday Rush Supplier Performance" sourceClass="HolidayRush.OtdFact">
  <dimension name="Supplier">
    <hierarchy name="H1">
      <level name="Supplier" sourceProperty="SupplierKey"/>
    </hierarchy>
  </dimension>
  <dimension name="Outcome">
    <hierarchy name="H1">
      <level name="Outcome" sourceProperty="Outcome"/>
    </hierarchy>
  </dimension>
</cube>
}

}
