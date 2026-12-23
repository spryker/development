<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

class TwigScopeStack
{
    /**
     * @var list<\Spryker\Zed\Development\Business\TwigStructure\Scanner\TwigScope>
     */
    protected array $scopes = [];

    public function push(TwigScope $scope): void
    {
        $this->scopes[] = $scope;
    }

    public function popBlockLike(): ?TwigScope
    {
        $top = end($this->scopes);

        if ($top === false || !$top->isBlockLike()) {
            return null;
        }

        return array_pop($this->scopes);
    }

    public function popKind(string $kind): ?TwigScope
    {
        $top = end($this->scopes);

        if ($top === false || $top->getKind() !== $kind) {
            return null;
        }

        return array_pop($this->scopes);
    }

    public function isEmpty(): bool
    {
        return $this->scopes === [];
    }

    public function getOpenScopeDescription(): string
    {
        $top = end($this->scopes);

        return $top === false ? '' : sprintf('%s "%s" opened at line %d', $top->getKind(), $top->getName(), $top->getFirstLine());
    }

    public function isInsideEmbed(): bool
    {
        foreach ($this->scopes as $scope) {
            if ($scope->getKind() === TwigScope::KIND_EMBED) {
                return true;
            }
        }

        return false;
    }

    public function isConditionalWithinNearestBlock(): bool
    {
        for ($index = count($this->scopes) - 1; $index >= 0; $index--) {
            if ($this->scopes[$index]->getKind() === TwigScope::KIND_CONDITIONAL) {
                return true;
            }

            if ($this->scopes[$index]->isBlockLike()) {
                return false;
            }
        }

        return false;
    }

    public function findNearestBlock(): ?TwigScope
    {
        for ($index = count($this->scopes) - 1; $index >= 0; $index--) {
            if ($this->scopes[$index]->getKind() === TwigScope::KIND_BLOCK) {
                return $this->scopes[$index];
            }
        }

        return null;
    }

    public function findNearestEmbeddingTagName(): ?string
    {
        for ($index = count($this->scopes) - 1; $index >= 0; $index--) {
            if ($this->scopes[$index]->getKind() === TwigScope::KIND_EMBED) {
                return $this->scopes[$index]->getName();
            }
        }

        return null;
    }

    public function findCallOwner(): ?TwigScope
    {
        for ($index = count($this->scopes) - 1; $index >= 0; $index--) {
            $scope = $this->scopes[$index];

            if ($scope->getKind() === TwigScope::KIND_BLOCK) {
                return $scope;
            }

            if ($scope->getKind() !== TwigScope::KIND_CONDITIONAL) {
                return null;
            }
        }

        return null;
    }

    public function isConditionalAbove(TwigScope $owner): bool
    {
        for ($index = count($this->scopes) - 1; $index >= 0; $index--) {
            if ($this->scopes[$index] === $owner) {
                return false;
            }

            if ($this->scopes[$index]->getKind() === TwigScope::KIND_CONDITIONAL) {
                return true;
            }
        }

        return false;
    }
}
