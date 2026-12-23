<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Generated\Shared\Transfer\TwigAssignmentTransfer;
use Twig\Token;

class TwigVariableReader implements TwigVariableReaderInterface
{
    protected const string TAG_SET = 'set';

    protected const string TAG_END_SET = 'endset';

    protected const string ASSIGNMENT_OPERATOR = '=';

    protected const string TARGET_SEPARATOR = ',';

    protected const string KEY_SEPARATOR = ':';

    protected const string CALL_OPENING = '(';

    /**
     * @var list<string>
     */
    protected const array PROPERTY_AND_FILTER_OPERATORS = ['.', '?.', '|'];

    /**
     * @var list<string>
     */
    protected const array TOKENS_BEFORE_KEY = ['{', ','];

    /**
     * @var list<string>
     */
    protected const array NAMING_TAGS = [TwigTokenScanner::TAG_BLOCK, 'for', self::TAG_SET];

    /**
     * @param list<\Twig\Token> $tokens
     *
     * @return list<\Generated\Shared\Transfer\TwigAssignmentTransfer>
     */
    public function readAssignments(array $tokens, int $tagIndex, ?string $enclosingBlockName): array
    {
        $variableNames = [];
        $valueIndex = $tagIndex + 1;

        while ($this->isTargetToken($tokens[$valueIndex] ?? null)) {
            if ($tokens[$valueIndex]->test(Token::NAME_TYPE)) {
                $variableNames[] = (string)$tokens[$valueIndex]->getValue();
            }

            $valueIndex++;
        }

        $lastIndex = $this->findLastIndex($tokens, $valueIndex);
        $assignments = [];

        foreach ($variableNames as $variableName) {
            $assignments[] = (new TwigAssignmentTransfer())
                ->setVariableName($variableName)
                ->setFirstLine($tokens[$tagIndex]->getLine())
                ->setLastLine($tokens[$lastIndex]->getLine())
                ->setEnclosingBlockName($enclosingBlockName)
                ->setIsOwnVariableRead($this->isReadBetween($tokens, $variableName, $valueIndex, $lastIndex));
        }

        return $assignments;
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    public function isAssignmentTag(array $tokens, int $index): bool
    {
        return $tokens[$index]->getValue() === static::TAG_SET && $this->isTagName($tokens, $index);
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    public function isVariableRead(array $tokens, int $index): bool
    {
        if (!$tokens[$index]->test(Token::NAME_TYPE) || $this->isTagName($tokens, $index) || $this->isNamedByTag($tokens, $index)) {
            return false;
        }

        $previousValue = $tokens[$index - 1]->getValue();
        $nextValue = isset($tokens[$index + 1]) ? $tokens[$index + 1]->getValue() : null;

        if (in_array($previousValue, static::PROPERTY_AND_FILTER_OPERATORS, true) || $nextValue === static::CALL_OPENING) {
            return false;
        }

        return $nextValue !== static::KEY_SEPARATOR || !in_array($previousValue, static::TOKENS_BEFORE_KEY, true);
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function isTagName(array $tokens, int $index): bool
    {
        return isset($tokens[$index - 1]) && $tokens[$index - 1]->test(Token::BLOCK_START_TYPE);
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function isNamedByTag(array $tokens, int $index): bool
    {
        $tagIndex = $index - 1;

        while ($tagIndex > 0 && !$this->isTagName($tokens, $tagIndex) && $this->isTargetToken($tokens[$tagIndex])) {
            $tagIndex--;
        }

        $tagToken = $tokens[$tagIndex] ?? null;

        if ($tagIndex <= 0 || $tagToken === null || !$this->isTagName($tokens, $tagIndex) || !in_array($tagToken->getValue(), static::NAMING_TAGS, true)) {
            return false;
        }

        return $tagToken->getValue() !== TwigTokenScanner::TAG_BLOCK || $index === $tagIndex + 1;
    }

    protected function isTargetToken(?Token $token): bool
    {
        return $token !== null && ($token->test(Token::NAME_TYPE) || $token->test(Token::PUNCTUATION_TYPE, static::TARGET_SEPARATOR));
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function findLastIndex(array $tokens, int $valueIndex): int
    {
        $isCapture = $tokens[$valueIndex]->getValue() !== static::ASSIGNMENT_OPERATOR;
        $openCaptures = 1;
        $lastIndex = count($tokens) - 1;

        for ($index = $valueIndex; $index <= $lastIndex; $index++) {
            if (!$isCapture && $tokens[$index]->test(Token::BLOCK_END_TYPE)) {
                return $index;
            }

            if ($isCapture && $this->isTagName($tokens, $index)) {
                $openCaptures += $this->countCaptureChange($tokens, $index);
            }

            if ($openCaptures === 0) {
                return $index;
            }
        }

        return $lastIndex;
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function countCaptureChange(array $tokens, int $index): int
    {
        if ($tokens[$index]->getValue() === static::TAG_END_SET) {
            return -1;
        }

        if (!$this->isAssignmentTag($tokens, $index)) {
            return 0;
        }

        $valueIndex = $index + 1;

        while ($this->isTargetToken($tokens[$valueIndex] ?? null)) {
            $valueIndex++;
        }

        return $tokens[$valueIndex]->getValue() === static::ASSIGNMENT_OPERATOR ? 0 : 1;
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function isReadBetween(array $tokens, string $variableName, int $firstIndex, int $lastIndex): bool
    {
        for ($index = $firstIndex; $index <= $lastIndex; $index++) {
            if ($tokens[$index]->getValue() === $variableName && $this->isVariableRead($tokens, $index)) {
                return true;
            }
        }

        return false;
    }
}
