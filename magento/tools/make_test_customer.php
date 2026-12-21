<?php
// Local demo only: a made-up wholesale test customer on this computer; password read from a private local file.
use Magento\Framework\App\Bootstrap;
require '/home/user/magento/src/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$pw = trim(file_get_contents('/home/user/.scratch-magento/test-customer.txt'));
$repo = $om->get(Magento\Customer\Api\CustomerRepositoryInterface::class);
try { $c = $repo->get('test.buyer@example.test', 1); echo "test customer already there\n"; exit; } catch (\Exception $e) {}
$c = $om->get(Magento\Customer\Api\Data\CustomerInterfaceFactory::class)->create();
$c->setWebsiteId(1)->setEmail('test.buyer@example.test')->setFirstname('Test')->setLastname('Buyer');
$om->get(Magento\Customer\Api\AccountManagementInterface::class)->createAccount($c, $pw);
echo "test customer made\n";
