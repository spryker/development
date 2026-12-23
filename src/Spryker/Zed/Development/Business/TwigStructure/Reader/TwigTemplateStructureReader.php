<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Reader;

use Generated\Shared\Transfer\TwigTemplateStructureCollectionTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureCriteriaTransfer;
use Spryker\Zed\Development\Business\TwigStructure\Analyzer\TwigTemplateAnalyzerInterface;

class TwigTemplateStructureReader implements TwigTemplateStructureReaderInterface
{
    public function __construct(protected TwigTemplateAnalyzerInterface $twigTemplateAnalyzer)
    {
    }

    public function getTwigTemplateStructureCollection(
        TwigTemplateStructureCriteriaTransfer $twigTemplateStructureCriteriaTransfer
    ): TwigTemplateStructureCollectionTransfer {
        $twigTemplateStructureCollectionTransfer = new TwigTemplateStructureCollectionTransfer();
        $twigTemplateStructureConditionsTransfer = $twigTemplateStructureCriteriaTransfer->getTwigTemplateStructureConditions();

        if ($twigTemplateStructureConditionsTransfer === null) {
            return $twigTemplateStructureCollectionTransfer;
        }

        foreach ($twigTemplateStructureConditionsTransfer->getTwigTemplateSources() as $twigTemplateSourceTransfer) {
            $twigTemplateStructureCollectionTransfer->addTwigTemplateStructure($this->twigTemplateAnalyzer->analyze($twigTemplateSourceTransfer));
        }

        return $twigTemplateStructureCollectionTransfer;
    }
}
