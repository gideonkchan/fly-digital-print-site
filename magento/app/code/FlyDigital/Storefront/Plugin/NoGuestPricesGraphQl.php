<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Framework\GraphQl\Config\Element\Field;
use Magento\Framework\GraphQl\Exception\GraphQlAuthorizationException;
use Magento\Framework\GraphQl\Query\ResolverInterface;
use Magento\Framework\GraphQl\Schema\Type\ResolveInfo;

/** Trade only: prices stay behind sign-in in GraphQL too, as on the storefront pages. */
class NoGuestPricesGraphQl
{
    public function beforeResolve(ResolverInterface $subject, Field $field, $context, ResolveInfo $info, ?array $value = null, ?array $args = null)
    {
        if (!$context->getExtensionAttributes()->getIsCustomer()) {
            throw new GraphQlAuthorizationException(__('Please log in to view pricing.'));
        }
        return null;
    }
}
