<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Framework\Exception\AuthorizationException;

/** Trade only: a guest can't start a cart through the REST or SOAP APIs (prices stay behind sign-in). */
class NoGuestCart
{
    public function beforeCreateEmptyCart(\Magento\Quote\Api\GuestCartManagementInterface $subject)
    {
        throw new AuthorizationException(__('Please log in to view pricing and order.'));
    }
}
