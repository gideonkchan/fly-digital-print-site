-- Attributes whose option source Magento 2 can't build. Both kinds stop the customer sign-up form with
-- "Missing required argument $options of Magento\Eav\Model\Entity\Attribute\Source\Config":
-- 1. Attributes the Magento 1 store pointed at "eav/entity_attribute_source_config", which the move maps to
--    Magento 2's Source\Config. That class can't be built without an options list, and Magento 2 itself
--    never stores it on an attribute.
-- 2. Customer and customer-address drop-downs with no source at all: for those entities
--    Magento 2 falls back to that same Source\Config. (Products fall back to the option table, so they're fine.)
-- Drop-downs get the normal option-table source, yes/no fields the yes/no source, anything else none.
-- The summary line also says how many options each fixed drop-down has (0 means an empty list on the form).
SELECT CONCAT('Attributes with an unusable option source, fixed now: ', COUNT(*), IF(COUNT(*) > 0, CONCAT(' (', GROUP_CONCAT(CONCAT(a.attribute_code, ' ', (SELECT COUNT(*) FROM eav_attribute_option o WHERE o.attribute_id = a.attribute_id), ' options', IF(a.is_required, ' required', '')) ORDER BY a.attribute_code SEPARATOR ', '), ')'), '')) AS ''
  FROM eav_attribute a JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
 WHERE a.source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Config'
    OR (t.entity_type_code IN ('customer', 'customer_address')
        AND COALESCE(a.source_model, '') = ''
        AND a.frontend_input IN ('select', 'multiselect'));
UPDATE eav_attribute a JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
   SET a.source_model = CASE WHEN a.frontend_input IN ('select', 'multiselect') THEN 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Table'
                             WHEN a.frontend_input = 'boolean' THEN 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Boolean' END
 WHERE a.source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Config'
    OR (t.entity_type_code IN ('customer', 'customer_address')
        AND COALESCE(a.source_model, '') = ''
        AND a.frontend_input IN ('select', 'multiselect'));
-- Customer and customer-address yes/no drop-downs that came over with no options of their own (the
-- Magento 1 store filled them from its own yes/no list): with the option-table source they have an empty
-- list, so a default of 1 stops the sign-up with "Attribute is_tax_exempt does not contain option with Id 1".
-- They get Magento's yes/no source and stay drop-downs. is_tax_exempt is set by staff and isn't on the old
-- store's sign-up form, so it also comes off Magento's sign-up form (customer_account_create).
SELECT CONCAT('Yes/no drop-downs with an empty option list, fixed now: ', COUNT(*), IF(COUNT(*) > 0, CONCAT(' (', GROUP_CONCAT(CONCAT(t.entity_type_code, ' ', a.attribute_code, ' default ', COALESCE(a.default_value, 'none')) ORDER BY t.entity_type_code, a.attribute_code SEPARATOR ', '), ')'), ''),
              '; is_tax_exempt taken off the sign-up form: ',
              (SELECT IF(COUNT(*) > 0, 'yes', 'no') FROM customer_form_attribute f JOIN eav_attribute x ON x.attribute_id = f.attribute_id JOIN eav_entity_type xt ON xt.entity_type_id = x.entity_type_id
                WHERE xt.entity_type_code = 'customer' AND x.attribute_code = 'is_tax_exempt' AND f.form_code = 'customer_account_create')) AS ''
  FROM eav_attribute a JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
 WHERE t.entity_type_code IN ('customer', 'customer_address')
   AND a.frontend_input = 'select'
   AND a.source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Table'
   AND (a.default_value IN ('0', '1') OR a.attribute_code = 'is_tax_exempt')
   AND NOT EXISTS (SELECT 1 FROM eav_attribute_option o WHERE o.attribute_id = a.attribute_id);
UPDATE eav_attribute a JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
   SET a.source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Boolean'
 WHERE t.entity_type_code IN ('customer', 'customer_address')
   AND a.frontend_input = 'select'
   AND a.source_model = 'Magento\\Eav\\Model\\Entity\\Attribute\\Source\\Table'
   AND (a.default_value IN ('0', '1') OR a.attribute_code = 'is_tax_exempt')
   AND NOT EXISTS (SELECT 1 FROM eav_attribute_option o WHERE o.attribute_id = a.attribute_id);
DELETE f FROM customer_form_attribute f
  JOIN eav_attribute a ON a.attribute_id = f.attribute_id
  JOIN eav_entity_type t ON t.entity_type_id = a.entity_type_id
 WHERE t.entity_type_code = 'customer' AND a.attribute_code = 'is_tax_exempt' AND f.form_code = 'customer_account_create';
