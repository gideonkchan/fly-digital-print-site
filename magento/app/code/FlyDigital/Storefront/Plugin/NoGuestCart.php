<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Framework\Exception\AuthorizationException;

/** Trade only: a guest can't start a cart through the REST or GraphQL APIs either (prices stay behind sign-in). */
class NoGuestCart
{
    public function beforeCreateEmptyCart($subject, ...$args)
    {
        throw new AuthorizationException(__('Please log in to view pricing and order.'));
    }

    public function beforeExecute($subject, ...$args)
    {
        throw new AuthorizationException(__('Please log in to view pricing and order.'));
    }
}
