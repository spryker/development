<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Source;

interface TwigStructuralTagScopeUpdaterInterface
{
    /**
     * @throws \Twig\Error\SyntaxError
     */
    public function updateScopes(TwigScopeStack $stack, Source $source, string $tagName, int $line): void;
}
