<?php
namespace FlyDigital\Storefront\Observer;

use Magento\Customer\Model\Session;
use Magento\Framework\App\ActionFlag;
use Magento\Framework\App\ActionInterface;
use Magento\Framework\Event\Observer;
use Magento\Framework\Event\ObserverInterface;
use Magento\Framework\Message\ManagerInterface;
use Magento\Framework\UrlInterface;

/** A guest can't add to the cart (trade only); send them to sign in. */
class GuestCartGuard implements ObserverInterface
{
    public function __construct(
        private Session $session,
        private ActionFlag $actionFlag,
        private UrlInterface $url,
        private ManagerInterface $messages
    ) {
    }

    public function execute(Observer $observer)
    {
        if ($this->session->isLoggedIn()) {
            return;
        }
        $this->actionFlag->set('', ActionInterface::FLAG_NO_DISPATCH, true);
        $this->messages->addNoticeMessage(__('Please log in to view pricing and order.'));
        $observer->getEvent()->getControllerAction()->getResponse()->setRedirect($this->url->getUrl('customer/account/login'));
    }
}
