<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Token;

class TwigFunctionCallMatcher implements TwigFunctionCallMatcherInterface
{
    protected const string ATTRIBUTE_ACCESS = '.';

    protected const string OPENING_PARENTHESIS = '(';

    protected const string CLOSING_PARENTHESIS = ')';

    protected const string ARGUMENT_SEPARATOR = ',';

    public function isFunctionCall(?Token $previousToken, ?Token $nextToken): bool
    {
        return $this->isSymbol($nextToken, static::OPENING_PARENTHESIS) && !$this->isSymbol($previousToken, static::ATTRIBUTE_ACCESS);
    }

    public function hasTemplateArgument(?Token $afterFirstArgument, ?Token $secondArgument): bool
    {
        return $afterFirstArgument !== null
            && $afterFirstArgument->test(Token::PUNCTUATION_TYPE, static::ARGUMENT_SEPARATOR)
            && $secondArgument !== null
            && !$secondArgument->test(Token::PUNCTUATION_TYPE, static::CLOSING_PARENTHESIS);
    }

    protected function isSymbol(?Token $token, string $symbol): bool
    {
        return $token !== null && $token->getValue() === $symbol && ($token->test(Token::OPERATOR_TYPE) || $token->test(Token::PUNCTUATION_TYPE));
    }
}
