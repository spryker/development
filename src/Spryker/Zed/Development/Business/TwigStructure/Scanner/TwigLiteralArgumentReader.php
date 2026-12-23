<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Token;

class TwigLiteralArgumentReader implements TwigLiteralArgumentReaderInterface
{
    /**
     * @var list<string>
     */
    protected const array ARGUMENT_TERMINATORS = [')', ','];

    public function readString(?Token $argument, ?Token $tokenAfterArgument): ?string
    {
        if ($argument === null || !$argument->test(Token::STRING_TYPE) || $tokenAfterArgument === null) {
            return null;
        }

        return in_array($tokenAfterArgument->getValue(), static::ARGUMENT_TERMINATORS, true) ? (string)$argument->getValue() : null;
    }
}
