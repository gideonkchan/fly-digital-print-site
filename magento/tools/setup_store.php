<?php
// Switches on the Fly theme, the notice block and the home page. Paths come from MAGENTO_ROOT and SITE_JSON
// (defaults: the local demo on this computer); the move kit's preview sets both.
use Magento\Framework\App\Bootstrap;
require (getenv('MAGENTO_ROOT') ?: '/home/user/magento/src') . '/app/bootstrap.php';
$om = Bootstrap::create(BP, $_SERVER)->getObjectManager();
$om->get(Magento\Framework\App\State::class)->setAreaCode('adminhtml');
$themes = $om->create(Magento\Theme\Model\ResourceModel\Theme\Collection::class)->addFieldToFilter('theme_path', 'FlyDigital/classic');
$reg = $om->get(Magento\Theme\Model\Theme\Registration::class); $reg->register();
$theme = $om->create(Magento\Theme\Model\ResourceModel\Theme\Collection::class)->getThemeByFullPath('frontend/FlyDigital/classic');
$cfg = $om->get(Magento\Framework\App\Config\Storage\WriterInterface::class);
$cfg->save('design/theme/theme_id', $theme->getId());
$cfg->save('general/store_information/name', 'Fly Digital Print');
$cfg->save('design/head/default_title', 'Fly Digital Print');
$cfg->save('design/head/title_suffix', ' | Fly Digital Print');
// Category pages as on the current site: Show 12 / 24 / 48 / All per page, sorted by name
$cfg->save('catalog/frontend/grid_per_page_values', '12,24,48');
$cfg->save('catalog/frontend/list_allow_all', '1');
$cfg->save('catalog/frontend/default_sort_by', 'name');
$cfg->save('catalog/frontend/grid_per_page', '12');
$cfg->save('catalog/frontend/list_mode', 'grid');
$cfg->save('web/default/cms_home_page', 'home');
$site = json_decode(file_get_contents(getenv('SITE_JSON') ?: '/home/user/site/src/site.json'), true);
$n = $site['notice']['groups'];
$e = fn($s) => htmlspecialchars($s, ENT_QUOTES);
$notice = '<div class="fdp-notice">'
  .'<p class="fdp-notice__small">'.$e($n[0]['lines'][0]).'</p>'
  .implode('', array_map(fn($l) => '<p class="fdp-notice__pink">'.$e($l).'</p>', $n[1]['lines']))
  .'<p class="fdp-notice__yellow fdp-notice__gap">'.$e($n[2]['lines'][0]).'</p>'
  .'<p class="fdp-notice__yellow">'.$e($n[2]['lines'][1]).'</p></div>';
$blockRepo = $om->get(Magento\Cms\Api\BlockRepositoryInterface::class);
$blockF = $om->get(Magento\Cms\Model\BlockFactory::class);
$b = $blockF->create()->load('fdp-notice', 'identifier');
$b->setIdentifier('fdp-notice')->setTitle('Turnaround and artwork notice')->setContent($notice)->setIsActive(1)->setStores([0]);
$blockRepo->save($b);
$home = <<<HTML
<div class="fdp-home-banner"><a href="{{store url='displays-and-prints.html'}}"><img src="{{view url='images/home-banner.jpg'}}" alt="Special sale: 50% off the 8ft straight pop up display with graphic"></a></div>
<div class="fdp-features">
<div><h3>High Quality Printing</h3><em>No Banding Lines Guarantee</em><p>Banding lines are horrible! At Fly Digital print you will never receive a banner or printed product from us with banding lines thanks to our no banding lines guarantee. We can confidently make this guarantee because we regularly inspect and change print heads and only use original Hewlett Packard parts and inks.</p></div>
<div><h3>Expect Quality Work Every Time</h3><p>At Fly Digital Print we know how difficult it can be to grow a print business. With our quality guarantee you can count on us to deliver a great large format print to you every time. Trust us with all your wholesale large format print needs. We guarantee you will love us.</p></div>
<div><h3>Customer Service &amp; Great Support</h3><p>We are here to support you. When you have a need to call us, don't worry, we won't transfer you to voicemail. We promise to answer your call when calling during business hours and for your convenience, you can also check the status of your orders anytime online. We understand that there are urgent times when you need to speak with someone. We are here to support you!</p></div>
</div>
<div class="fdp-quality"><div class="fdp-wrap"><div class="fdp-seal">Trade Only</div><div><h2>Quality Guarantee</h2><p>We guarantee your prints to be free of banding lines and full of color. We use quality name brand materials and original manufacturer's inks to ensure the quality and consistency you'd expect from a quality vendor. We know of no one else who truly believes that quality prints start with quality materials. Whatever your needs may be from prints to displays, have comfort in knowing that you will deliver a high quality product to your customer.</p></div></div></div>
HTML;
$pageRepo = $om->get(Magento\Cms\Api\PageRepositoryInterface::class);
$pF = $om->get(Magento\Cms\Model\PageFactory::class);
$p = $pF->create()->load('home', 'identifier');
$p->setIdentifier('home')->setTitle('Wholesale Banners | Large Format Trade Printing')->setPageLayout('1column')->setContent($home)->setContentHeading('')->setIsActive(1)->setStores([0]);
$pageRepo->save($p);
echo "theme ".$theme->getId()." set, notice and home page saved\n";
