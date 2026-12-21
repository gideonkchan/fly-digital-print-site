<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Customer\CustomerData\Customer;
use Magento\Customer\Helper\Session\CurrentCustomer;

/** Adds the customer's number to the private "customer" data, for "Client ID" in the header on cached pages. */
class CustomerSectionId
{
    public function __construct(private CurrentCustomer $currentCustomer)
    {
    }

    public function afterGetSectionData(Customer $subject, array $result): array
    {
        if ($this->currentCustomer->getCustomerId()) {
            $result['fdp_client_id'] = (int)$this->currentCustomer->getCustomerId();
        }
        return $result;
    }
}
