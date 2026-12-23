<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Communication\Encoder;

use Generated\Shared\Transfer\TwigAssignmentTransfer;
use Generated\Shared\Transfer\TwigBlockTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureCollectionTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureTransfer;

class TwigStructureResponseEncoder implements TwigStructureResponseEncoderInterface
{
    protected const string SCOPE_TEMPLATE = 'template';

    public function __construct(protected int $schemaVersion)
    {
    }

    public function encode(TwigTemplateStructureCollectionTransfer $twigTemplateStructureCollectionTransfer): string
    {
        $templates = [];

        foreach ($twigTemplateStructureCollectionTransfer->getTwigTemplateStructures() as $twigTemplateStructureTransfer) {
            $templates[] = $this->mapTemplate($twigTemplateStructureTransfer);
        }

        return json_encode([
            'schemaVersion' => $this->schemaVersion,
            'templates' => $templates,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    }

    /**
     * @return array<string, mixed>
     */
    protected function mapTemplate(TwigTemplateStructureTransfer $twigTemplateStructureTransfer): array
    {
        $blocks = [];
        $assignments = [];

        foreach ($twigTemplateStructureTransfer->getTwigBlocks() as $twigBlockTransfer) {
            $blocks[] = $this->mapBlock($twigBlockTransfer);
        }

        foreach ($twigTemplateStructureTransfer->getTwigAssignments() as $twigAssignmentTransfer) {
            $assignments[] = $this->mapAssignment($twigAssignmentTransfer);
        }

        return [
            'id' => $twigTemplateStructureTransfer->getIdOrFail(),
            'extendsTemplate' => $twigTemplateStructureTransfer->getExtendsTemplate(),
            'extendsNamespace' => $twigTemplateStructureTransfer->getExtendsNamespace(),
            'blocks' => $blocks,
            'assignments' => $assignments,
            'error' => $twigTemplateStructureTransfer->getError(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    protected function mapBlock(TwigBlockTransfer $twigBlockTransfer): array
    {
        return [
            'name' => $twigBlockTransfer->getNameOrFail(),
            'firstLine' => $twigBlockTransfer->getFirstLineOrFail(),
            'lastLine' => $twigBlockTransfer->getLastLineOrFail(),
            'parentBlock' => $twigBlockTransfer->getEnclosingBlockName(),
            'scope' => $twigBlockTransfer->getEmbeddingTagName() ?? static::SCOPE_TEMPLATE,
            'embedded' => $twigBlockTransfer->getEmbeddingTagName() !== null,
            'declaredConditionally' => (bool)$twigBlockTransfer->getIsDeclaredConditionally(),
            'callsParent' => (bool)$twigBlockTransfer->getIsParentCalled(),
            'callsParentConditionally' => (bool)$twigBlockTransfer->getIsParentCalledConditionally(),
            'callsBlockFunction' => $twigBlockTransfer->getCalledBlockNames(),
            'readsVariables' => $twigBlockTransfer->getReadVariableNames(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    protected function mapAssignment(TwigAssignmentTransfer $twigAssignmentTransfer): array
    {
        return [
            'variable' => $twigAssignmentTransfer->getVariableNameOrFail(),
            'firstLine' => $twigAssignmentTransfer->getFirstLineOrFail(),
            'lastLine' => $twigAssignmentTransfer->getLastLineOrFail(),
            'parentBlock' => $twigAssignmentTransfer->getEnclosingBlockName(),
            'readsItself' => (bool)$twigAssignmentTransfer->getIsOwnVariableRead(),
        ];
    }
}
