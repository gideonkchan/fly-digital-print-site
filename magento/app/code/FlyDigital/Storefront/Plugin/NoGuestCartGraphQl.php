<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Framework\GraphQl\Exception\GraphQlAuthorizationException;
use Magento\QuoteGraphQl\Model\Cart\CreateEmptyCartForGuest;

/** Trade only: a guest can't start a cart through GraphQL either. */
class NoGuestCartGraphQl
{
    public function beforeExecute(CreateEmptyCartForGuest $subject, ?string $predefinedMaskedQuoteId = null)
    {
        throw new GraphQlAuthorizationException(__('Please log in to view pricing and order.'));
    }
}
