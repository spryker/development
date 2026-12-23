<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

interface TwigVariableReaderInterface
{
    /**
     * @param list<\Twig\Token> $tokens
     *
     * @return list<\Generated\Shared\Transfer\TwigAssignmentTransfer>
     */
    public function readAssignments(array $tokens, int $tagIndex, ?string $enclosingBlockName): array;

    /**
     * @param list<\Twig\Token> $tokens
     */
    public function isAssignmentTag(array $tokens, int $index): bool;

    /**
     * @param list<\Twig\Token> $tokens
     */
    public function isVariableRead(array $tokens, int $index): bool;
}
