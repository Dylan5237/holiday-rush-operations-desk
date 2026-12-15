/// Only feasible options reach this comparator. Prefer fewer extra units.
Class HolidayRushRehearsal.PreferFewer Extends Ens.Rule.Definition [ ProcedureBlock ]
{
Parameter RuleAssistClass = "Ens.Rule.GeneralBusinessRuleAssist";

XData RuleDefinition [ XMLNamespace = "http://www.intersystems.com/rule" ]
{
<ruleDefinition alias="" context="SC.Core.BP.Message.ComparatorContext" production="">
<ruleSet name="" effectiveBegin="" effectiveEnd="">
<rule name="Minimum extra units">
<when condition="optionA.HR2ExtraUnits &lt; optionB.HR2ExtraUnits"><return>"A"</return></when>
<when condition="optionA.HR2ExtraUnits &gt; optionB.HR2ExtraUnits"><return>"B"</return></when>
<otherwise><return>"equal"</return></otherwise>
</rule>
</ruleSet>
</ruleDefinition>
}
}
