<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Generated\Shared\Transfer\TwigBlockTransfer;

class TwigScope
{
    public const string KIND_BLOCK = 'block';

    public const string KIND_EMBEDDED_BLOCK = 'embedded-block';

    public const string KIND_EMBED = 'embed';

    public const string KIND_CONDITIONAL = 'conditional';

    protected bool $callsParent = false;

    protected bool $callsParentConditionally = false;

    /**
     * @var list<string|null>
     */
    protected array $calledBlockNames = [];

    /**
     * @var array<string, string>
     */
    protected array $readVariableNames = [];

    public function __construct(
        protected string $kind,
        protected string $name,
        protected int $firstLine,
        protected ?string $enclosingBlockName,
        protected bool $isDeclaredConditionally = false,
        protected ?string $embeddingTagName = null,
    ) {
    }

    public function getKind(): string
    {
        return $this->kind;
    }

    public function isBlockLike(): bool
    {
        return $this->kind === static::KIND_BLOCK || $this->kind === static::KIND_EMBEDDED_BLOCK;
    }

    public function markParentCall(bool $isConditional): void
    {
        if ($isConditional) {
            $this->callsParentConditionally = true;

            return;
        }

        $this->callsParent = true;
    }

    public function markBlockFunctionCall(?string $blockName): void
    {
        if (!in_array($blockName, $this->calledBlockNames, true)) {
            $this->calledBlockNames[] = $blockName;
        }
    }

    public function markVariableRead(string $variableName): void
    {
        $this->readVariableNames[$variableName] = $variableName;
    }

    public function toTwigBlockTransfer(int $lastLine): TwigBlockTransfer
    {
        return (new TwigBlockTransfer())
            ->setName($this->name)
            ->setFirstLine($this->firstLine)
            ->setLastLine($lastLine)
            ->setEnclosingBlockName($this->enclosingBlockName)
            ->setEmbeddingTagName($this->embeddingTagName)
            ->setIsDeclaredConditionally($this->isDeclaredConditionally)
            ->setIsParentCalled($this->callsParent)
            ->setIsParentCalledConditionally($this->callsParentConditionally)
            ->setCalledBlockNames($this->calledBlockNames)
            ->setReadVariableNames(array_values($this->readVariableNames));
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getFirstLine(): int
    {
        return $this->firstLine;
    }
}
