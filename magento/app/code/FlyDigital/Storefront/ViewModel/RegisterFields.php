<?php
namespace FlyDigital\Storefront\ViewModel;

use Magento\Customer\Api\CustomerMetadataInterface;
use Magento\Framework\View\Element\Block\ArgumentInterface;

/**
 * The extra sign-up fields the old store asked for (seller's permit, company details), read from the
 * customer attributes themselves so labels and "required" follow the attribute settings.
 * Only attributes that exist, are visible and are on the "customer_account_create" form are returned:
 * Magento saves only those from the sign-up form, and a missing one must never break the page.
 */
class RegisterFields implements ArgumentInterface
{
    public const FORM_CODE = 'customer_account_create';

    /** @var CustomerMetadataInterface */
    private $customerMetadata;

    /** @var \Magento\Customer\Api\Data\AttributeMetadataInterface[]|null */
    private $formAttributes;

    public function __construct(CustomerMetadataInterface $customerMetadata)
    {
        $this->customerMetadata = $customerMetadata;
    }

    /**
     * Fields for the given attribute codes, in that order, skipping any that can't be shown.
     *
     * @param string[] $codes
     * @return array[] each with code, label, required, input, note, options (value => label), class, accept
     */
    public function getFields(array $codes): array
    {
        $fields = [];
        foreach ($codes as $code) {
            $field = $this->getField($code);
            if ($field !== null) {
                $fields[] = $field;
            }
        }
        return $fields;
    }

    public function getField(string $code): ?array
    {
        $attributes = $this->getFormAttributes();
        if (!isset($attributes[$code])) {
            return null;
        }
        $meta = $attributes[$code];
        try {
            if (!$meta->isVisible()) {
                return null;
            }
            $label = (string)($meta->getStoreLabel() ?: $meta->getFrontendLabel() ?: $code);
            $input = (string)$meta->getFrontendInput();
            $extensions = '';
            foreach ((array)$meta->getValidationRules() as $rule) {
                if ($rule->getName() === 'file_extensions') {
                    $extensions = (string)$rule->getValue();
                }
            }
            $options = [];
            if (in_array($input, ['select', 'boolean'], true)) {
                foreach ((array)$meta->getOptions() as $option) {
                    $value = (string)$option->getValue();
                    if ($value !== '') {
                        $options[$value] = (string)$option->getLabel();
                    }
                }
            }
            $accept = '';
            if ($extensions !== '') {
                $list = array_filter(array_map('trim', explode(',', $extensions)));
                $accept = implode(',', array_map(static function ($ext) {
                    return '.' . ltrim($ext, '.');
                }, $list));
            }
            return [
                'code' => $code,
                'label' => $label,
                'required' => (bool)$meta->isRequired(),
                'input' => $input,
                'note' => (string)$meta->getNote(),
                'extensions' => $extensions,
                'accept' => $accept,
                'options' => $options,
                'class' => (string)$meta->getFrontendClass(),
            ];
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Required fields added by the store (not Magento's own) that are on the sign-up form but not in $listed.
     * The store checks every required field when it saves a new account, so any such field must be shown.
     *
     * @param string[] $listed
     * @return array[]
     */
    public function getOtherRequiredFields(array $listed): array
    {
        $fields = [];
        foreach ($this->getFormAttributes() as $code => $meta) {
            try {
                if (in_array($code, $listed, true) || !$meta->isUserDefined() || !$meta->isRequired()) {
                    continue;
                }
            } catch (\Throwable $e) {
                continue;
            }
            $field = $this->getField((string)$code);
            if ($field !== null) {
                $fields[] = $field;
            }
        }
        return $fields;
    }

    /** @return \Magento\Customer\Api\Data\AttributeMetadataInterface[] keyed by attribute code */
    private function getFormAttributes(): array
    {
        if ($this->formAttributes === null) {
            try {
                $this->formAttributes = $this->customerMetadata->getAttributes(self::FORM_CODE);
            } catch (\Throwable $e) {
                $this->formAttributes = [];
            }
        }
        return $this->formAttributes;
    }
}
