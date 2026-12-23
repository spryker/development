<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Error\SyntaxError;
use Twig\Source;
use Twig\Token;

class TwigTokenScanner implements TwigTokenScannerInterface
{
    public const string TAG_BLOCK = 'block';

    protected const string TAG_END_BLOCK = 'endblock';

    /**
     * @var list<string>
     */
    protected const array CONDITIONAL_OPERATORS = ['?', '?:', '??'];

    protected const string PARENT_FUNCTION = 'parent';

    public function __construct(
        protected TwigStructuralTagScopeUpdaterInterface $structuralTagScopeUpdater,
        protected TwigLiteralArgumentReaderInterface $literalArgumentReader,
        protected TwigFunctionCallMatcherInterface $functionCallMatcher,
        protected TwigVariableReaderInterface $variableReader,
    ) {
    }

    /**
     * @param list<\Twig\Token> $tokens
     *
     * @throws \Twig\Error\SyntaxError
     */
    public function scan(array $tokens, Source $source): TwigScanState
    {
        $scanState = new TwigScanState($tokens, $source);

        foreach (array_keys($tokens) as $index) {
            $this->scanToken($scanState, $index);
        }

        if (!$scanState->getStack()->isEmpty()) {
            throw new SyntaxError(sprintf('The template is not balanced: %s has no closing tag.', $scanState->getStack()->getOpenScopeDescription()), -1, $source);
        }

        return $scanState;
    }

    protected function scanToken(TwigScanState $scanState, int $index): void
    {
        $token = $scanState->getTokens()[$index];

        if ($token->test(Token::BLOCK_START_TYPE) || $token->test(Token::VAR_START_TYPE)) {
            $scanState->startStatement();

            return;
        }

        if ($token->test(Token::BLOCK_END_TYPE) || $token->test(Token::VAR_END_TYPE)) {
            $this->endStatement($scanState, $token);

            return;
        }

        if (($token->test(Token::OPERATOR_TYPE) || $token->test(Token::PUNCTUATION_TYPE)) && in_array($token->getValue(), static::CONDITIONAL_OPERATORS, true)) {
            $scanState->markConditionalOperator();

            return;
        }

        if ($token->test(Token::NAME_TYPE)) {
            $this->scanVariable($scanState, $index);
            $this->scanName($scanState, $index);
        }
    }

    protected function scanVariable(TwigScanState $scanState, int $index): void
    {
        $tokens = $scanState->getTokens();
        $stack = $scanState->getStack();

        if ($this->variableReader->isVariableRead($tokens, $index)) {
            $stack->findNearestBlock()?->markVariableRead((string)$tokens[$index]->getValue());

            return;
        }

        if ($this->variableReader->isAssignmentTag($tokens, $index) && !$stack->isInsideEmbed()) {
            $scanState->addAssignments($this->variableReader->readAssignments($tokens, $index, $stack->findNearestBlock()?->getName()));
        }
    }

    protected function scanName(TwigScanState $scanState, int $index): void
    {
        $token = $scanState->getTokens()[$index];
        $previousToken = $scanState->findToken($index - 1);
        $nextToken = $scanState->findToken($index + 1);

        if ($previousToken !== null && $previousToken->test(Token::BLOCK_START_TYPE)) {
            $this->scanTag($scanState, $token, $nextToken, $scanState->findToken($index + 2));

            return;
        }

        if ($this->functionCallMatcher->isFunctionCall($previousToken, $nextToken)) {
            $this->scanFunctionCall($scanState, $token, $scanState->findToken($index + 2), $scanState->findToken($index + 3), $scanState->findToken($index + 4));
        }
    }

    protected function endStatement(TwigScanState $scanState, Token $token): void
    {
        foreach ($scanState->takePendingParentCalls() as [$owner, $isInsideConditionalTag]) {
            $owner->markParentCall($isInsideConditionalTag || $scanState->hasConditionalOperator());
        }

        $shortFormScope = $scanState->getShortFormScope();

        if ($shortFormScope !== null) {
            $scanState->getStack()->popBlockLike();
            $this->recordBlock($scanState, $shortFormScope, $token->getLine());
            $scanState->setShortFormScope(null);
        }
    }

    protected function scanTag(TwigScanState $scanState, Token $tagName, ?Token $first, ?Token $second): void
    {
        $name = (string)$tagName->getValue();

        if ($name === static::TAG_BLOCK) {
            $this->openBlock($scanState, $tagName, $first, $second);

            return;
        }

        if ($name === static::TAG_END_BLOCK) {
            $this->closeBlock($scanState, $tagName);

            return;
        }

        $this->structuralTagScopeUpdater->updateScopes($scanState->getStack(), $scanState->getSource(), $name, $tagName->getLine());
    }

    protected function openBlock(TwigScanState $scanState, Token $tagName, ?Token $first, ?Token $second): void
    {
        $stack = $scanState->getStack();
        $isShortForm = $second !== null && !$second->test(Token::BLOCK_END_TYPE);
        $kind = $stack->isInsideEmbed() ? TwigScope::KIND_EMBEDDED_BLOCK : TwigScope::KIND_BLOCK;
        $scope = new TwigScope($kind, $first !== null ? (string)$first->getValue() : '', $tagName->getLine(), $stack->findNearestBlock()?->getName(), $stack->isConditionalWithinNearestBlock(), $stack->findNearestEmbeddingTagName());
        $stack->push($scope);

        if ($isShortForm) {
            $scanState->setShortFormScope($scope);
        }
    }

    protected function closeBlock(TwigScanState $scanState, Token $tagName): void
    {
        $scope = $scanState->getStack()->popBlockLike();

        if ($scope === null) {
            throw new SyntaxError(sprintf('Unexpected "endblock" at line %d: there is no open block.', $tagName->getLine()), $tagName->getLine(), $scanState->getSource());
        }

        $this->recordBlock($scanState, $scope, $tagName->getLine());
    }

    protected function scanFunctionCall(
        TwigScanState $scanState,
        Token $functionName,
        ?Token $firstArgument,
        ?Token $afterFirstArgument,
        ?Token $secondArgument,
    ): void {
        $stack = $scanState->getStack();
        $owner = $stack->findCallOwner();

        if ($owner === null) {
            return;
        }

        if ($functionName->getValue() === static::PARENT_FUNCTION) {
            $scanState->addPendingParentCall($owner, $stack->isConditionalAbove($owner));

            return;
        }

        if ($functionName->getValue() === static::TAG_BLOCK && !$this->functionCallMatcher->hasTemplateArgument($afterFirstArgument, $secondArgument)) {
            $owner->markBlockFunctionCall($this->literalArgumentReader->readString($firstArgument, $afterFirstArgument));
        }
    }

    protected function recordBlock(TwigScanState $scanState, TwigScope $scope, int $lastLine): void
    {
        if ($scope->getKind() === TwigScope::KIND_BLOCK) {
            $scanState->addBlock($scope->toTwigBlockTransfer($lastLine));

            return;
        }

        if ($scope->getKind() === TwigScope::KIND_EMBEDDED_BLOCK) {
            $scanState->addEmbeddedBlock($scope->toTwigBlockTransfer($lastLine));
        }
    }
}
