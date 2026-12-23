<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Reader;

use Twig\Lexer;
use Twig\Source;
use Twig\Token;

class TwigExtendsTagReader implements TwigExtendsTagReaderInterface
{
    protected const string EXTENDS_TAG_NAME = 'extends';

    public function __construct(protected Lexer $lexer)
    {
    }

    public function readTokens(string $twigSource, string $templateName): array
    {
        $stream = $this->lexer->tokenize(new Source($twigSource, $templateName));
        $isInsideExtendsTag = false;
        $previousToken = null;
        $tokens = [];

        while (!$stream->isEOF()) {
            $token = $stream->next();

            if ($isInsideExtendsTag && !$token->test(Token::BLOCK_END_TYPE)) {
                $tokens[] = $token;
            }

            $isInsideExtendsTag = $this->isInsideExtendsTagAfter($token, $previousToken, $isInsideExtendsTag);
            $previousToken = $token;
        }

        return $tokens;
    }

    protected function isInsideExtendsTagAfter(Token $token, ?Token $previousToken, bool $wasInsideExtendsTag): bool
    {
        if ($token->test(Token::BLOCK_END_TYPE)) {
            return false;
        }

        if ($previousToken !== null && $previousToken->test(Token::BLOCK_START_TYPE) && $token->test(Token::NAME_TYPE, static::EXTENDS_TAG_NAME)) {
            return true;
        }

        return $wasInsideExtendsTag;
    }
}
