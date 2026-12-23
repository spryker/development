<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Generated\Shared\Transfer\TwigBlockTransfer;
use Twig\Source;
use Twig\Token;

class TwigScanState
{
    protected TwigScopeStack $stack;

    /**
     * @var list<\Generated\Shared\Transfer\TwigBlockTransfer>
     */
    protected array $blocks = [];

    /**
     * @var list<\Generated\Shared\Transfer\TwigBlockTransfer>
     */
    protected array $embeddedBlocks = [];

    /**
     * @var list<\Generated\Shared\Transfer\TwigAssignmentTransfer>
     */
    protected array $assignments = [];

    /**
     * @var list<array{0: \Spryker\Zed\Development\Business\TwigStructure\Scanner\TwigScope, 1: bool}>
     */
    protected array $pendingParentCalls = [];

    protected ?TwigScope $shortFormScope = null;

    protected bool $hasConditionalOperator = false;

    /**
     * @param list<\Twig\Token> $tokens
     */
    public function __construct(protected array $tokens, protected Source $source)
    {
        $this->stack = new TwigScopeStack();
    }

    /**
     * @return list<\Twig\Token>
     */
    public function getTokens(): array
    {
        return $this->tokens;
    }

    public function findToken(int $index): ?Token
    {
        return $this->tokens[$index] ?? null;
    }

    public function getSource(): Source
    {
        return $this->source;
    }

    public function getStack(): TwigScopeStack
    {
        return $this->stack;
    }

    public function addBlock(TwigBlockTransfer $twigBlockTransfer): void
    {
        $this->blocks[] = $twigBlockTransfer;
    }

    /**
     * @return list<\Generated\Shared\Transfer\TwigBlockTransfer>
     */
    public function getBlocks(): array
    {
        return $this->blocks;
    }

    public function addEmbeddedBlock(TwigBlockTransfer $twigBlockTransfer): void
    {
        $this->embeddedBlocks[] = $twigBlockTransfer;
    }

    /**
     * @return list<\Generated\Shared\Transfer\TwigBlockTransfer>
     */
    public function getEmbeddedBlocks(): array
    {
        return $this->embeddedBlocks;
    }

    /**
     * @param list<\Generated\Shared\Transfer\TwigAssignmentTransfer> $twigAssignmentTransfers
     */
    public function addAssignments(array $twigAssignmentTransfers): void
    {
        array_push($this->assignments, ...$twigAssignmentTransfers);
    }

    /**
     * @return list<\Generated\Shared\Transfer\TwigAssignmentTransfer>
     */
    public function getAssignments(): array
    {
        return $this->assignments;
    }

    public function startStatement(): void
    {
        $this->pendingParentCalls = [];
        $this->hasConditionalOperator = false;
    }

    public function addPendingParentCall(TwigScope $owner, bool $isInsideConditionalTag): void
    {
        $this->pendingParentCalls[] = [$owner, $isInsideConditionalTag];
    }

    /**
     * @return list<array{0: \Spryker\Zed\Development\Business\TwigStructure\Scanner\TwigScope, 1: bool}>
     */
    public function takePendingParentCalls(): array
    {
        $pendingParentCalls = $this->pendingParentCalls;
        $this->pendingParentCalls = [];

        return $pendingParentCalls;
    }

    public function markConditionalOperator(): void
    {
        $this->hasConditionalOperator = true;
    }

    public function hasConditionalOperator(): bool
    {
        return $this->hasConditionalOperator;
    }

    public function setShortFormScope(?TwigScope $shortFormScope): void
    {
        $this->shortFormScope = $shortFormScope;
    }

    public function getShortFormScope(): ?TwigScope
    {
        return $this->shortFormScope;
    }
}
