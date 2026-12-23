<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Analyzer;

use Generated\Shared\Transfer\TwigTemplateSourceTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureTransfer;

interface TwigTemplateAnalyzerInterface
{
    public function analyze(TwigTemplateSourceTransfer $twigTemplateSourceTransfer): TwigTemplateStructureTransfer;
}
