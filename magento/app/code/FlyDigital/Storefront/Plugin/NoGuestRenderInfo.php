<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Authorization\Model\UserContextInterface;
use Magento\Catalog\Api\ProductRenderListInterface;
use Magento\Framework\Api\SearchCriteriaInterface;
use Magento\Framework\Exception\AuthorizationException;

/** Trade only: the open products-render-info API returns prices, so a guest can't use it. */
class NoGuestRenderInfo
{
    public function __construct(private UserContextInterface $userContext)
    {
    }

    public function beforeGetList(ProductRenderListInterface $subject, SearchCriteriaInterface $searchCriteria, $storeId, $currencyCode)
    {
        $type = (int)$this->userContext->getUserType();
        if (!$this->userContext->getUserId() || $type === UserContextInterface::USER_TYPE_GUEST) {
            throw new AuthorizationException(__('Please log in to view pricing.'));
        }
        return null;
    }
}
