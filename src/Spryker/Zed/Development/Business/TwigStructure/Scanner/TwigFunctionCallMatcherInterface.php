<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Token;

interface TwigFunctionCallMatcherInterface
{
    public function isFunctionCall(?Token $previousToken, ?Token $nextToken): bool;

    public function hasTemplateArgument(?Token $afterFirstArgument, ?Token $secondArgument): bool;
}
