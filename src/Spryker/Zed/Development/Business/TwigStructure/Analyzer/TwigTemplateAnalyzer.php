<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Analyzer;

use Generated\Shared\Transfer\TwigTemplateSourceTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureTransfer;
use Spryker\Zed\Development\Business\TwigStructure\Expander\TwigBlockStructureExpanderInterface;
use Spryker\Zed\Development\Business\TwigStructure\Expander\TwigExtendsTemplateExpanderInterface;
use Twig\Error\SyntaxError;

class TwigTemplateAnalyzer implements TwigTemplateAnalyzerInterface
{
    public function __construct(
        protected TwigBlockStructureExpanderInterface $twigBlockStructureExpander,
        protected TwigExtendsTemplateExpanderInterface $twigExtendsTemplateExpander,
    ) {
    }

    public function analyze(TwigTemplateSourceTransfer $twigTemplateSourceTransfer): TwigTemplateStructureTransfer
    {
        $id = $twigTemplateSourceTransfer->getIdOrFail();
        $source = $twigTemplateSourceTransfer->getSource();

        if ($source === null) {
            return (new TwigTemplateStructureTransfer())
                ->setId($id)
                ->setError(sprintf('Template "%s" has no string "source". Send the Twig source of the template as a string, or leave the template out of the request.', $id));
        }

        try {
            $twigTemplateStructureTransfer = $this->twigBlockStructureExpander->expand((new TwigTemplateStructureTransfer())->setId($id), $source);

            return $this->twigExtendsTemplateExpander->expand($twigTemplateStructureTransfer, $source);
        } catch (SyntaxError $exception) {
            return (new TwigTemplateStructureTransfer())
                ->setId($id)
                ->setError(sprintf('Template "%s" cannot be tokenised: %s Fix the Twig syntax of that template; no blocks are reported for it until it tokenises.', $id, $exception->getMessage()));
        }
    }
}
