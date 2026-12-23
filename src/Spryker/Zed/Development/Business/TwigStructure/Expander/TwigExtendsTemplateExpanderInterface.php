<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Expander;

use Generated\Shared\Transfer\TwigTemplateStructureTransfer;

interface TwigExtendsTemplateExpanderInterface
{
    /**
     * @throws \Twig\Error\SyntaxError
     */
    public function expand(TwigTemplateStructureTransfer $twigTemplateStructureTransfer, string $twigSource): TwigTemplateStructureTransfer;
}
