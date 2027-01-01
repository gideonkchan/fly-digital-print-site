-- Attributes the Magento 1 store pointed at "eav/entity_attribute_source_config", which the move maps to
-- Magento 2's Source\Config. That class can't be built without an options list, so any form that uses such
-- an attribute (creating a customer account, for one) fails with "Missing required argument $options".
-- Magento 2 itself never stores it on an attribute, so: drop-downs get the normal option-table source, yes/no
-- fields the yes/no source, the rest none.
SELECT CONCAT('Attributes with an unusable option source, fixed now: ', COUNT(*), IF(COUNT(*) > 0, CONCAT(' (', GROUP_CONCAT(attribute_code ORDER BY attribute_code SEPARATOR ', '), ')'), '')) AS ''
  FROM eav_attribute WHERE source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Config';
UPDATE eav_attribute
   SET source_model = CASE WHEN frontend_input IN ('select', 'multiselect') THEN 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Table'
                           WHEN frontend_input = 'boolean' THEN 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Boolean' END
 WHERE source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Config';
