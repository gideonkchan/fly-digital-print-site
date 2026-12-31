<?php
namespace FlyDigital\Storefront\Plugin;

use Magento\Catalog\Block\Product\ReviewRendererInterface;
use Magento\Review\Block\Product\ReviewRenderer;

/** Category grids show the stars and "0 Review(s)" for products with no reviews yet, as on the current site. */
class ZeroReviews
{
    public function beforeGetReviewsSummaryHtml(ReviewRenderer $subject, $product, $templateType = ReviewRendererInterface::DEFAULT_VIEW, $displayIfNoReviews = false)
    {
        if ($templateType === ReviewRendererInterface::SHORT_VIEW) {
            $displayIfNoReviews = true;
        }
        return [$product, $templateType, $displayIfNoReviews];
    }
}
