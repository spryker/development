<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Expander;

use ArrayObject;
use Generated\Shared\Transfer\TwigBlockTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureTransfer;
use Spryker\Zed\Development\Business\TwigStructure\Scanner\TwigTokenScannerInterface;
use Twig\Lexer;
use Twig\Source;

class TwigBlockStructureExpander implements TwigBlockStructureExpanderInterface
{
    public function __construct(
        protected Lexer $lexer,
        protected TwigTokenScannerInterface $twigTokenScanner,
    ) {
    }

    public function expand(TwigTemplateStructureTransfer $twigTemplateStructureTransfer, string $twigSource): TwigTemplateStructureTransfer
    {
        $source = new Source($twigSource, $twigTemplateStructureTransfer->getIdOrFail());
        $twigScanState = $this->twigTokenScanner->scan($this->readTokens($source), $source);
        $twigBlockTransfers = [...$twigScanState->getBlocks(), ...$twigScanState->getEmbeddedBlocks()];

        usort($twigBlockTransfers, $this->compareByPosition(...));

        return $twigTemplateStructureTransfer
            ->setTwigBlocks(new ArrayObject($twigBlockTransfers))
            ->setTwigAssignments(new ArrayObject($twigScanState->getAssignments()));
    }

    protected function compareByPosition(TwigBlockTransfer $leftTwigBlockTransfer, TwigBlockTransfer $rightTwigBlockTransfer): int
    {
        return [$leftTwigBlockTransfer->getFirstLineOrFail(), $rightTwigBlockTransfer->getLastLineOrFail()]
            <=> [$rightTwigBlockTransfer->getFirstLineOrFail(), $leftTwigBlockTransfer->getLastLineOrFail()];
    }

    /**
     * @return list<\Twig\Token>
     */
    protected function readTokens(Source $source): array
    {
        $stream = $this->lexer->tokenize($source);
        $tokens = [];

        while (!$stream->isEOF()) {
            $tokens[] = $stream->next();
        }

        return $tokens;
    }
}
