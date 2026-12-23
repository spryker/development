<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace SprykerTest\Zed\Development\Business\TwigStructure;

use Codeception\Test\Unit;
use Generated\Shared\Transfer\TwigAssignmentTransfer;
use Generated\Shared\Transfer\TwigTemplateSourceTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureConditionsTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureCriteriaTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureTransfer;
use Spryker\Zed\Development\Business\DevelopmentBusinessFactory;
use Spryker\Zed\Development\Business\TwigStructure\Reader\TwigTemplateStructureReaderInterface;

/**
 * Auto-generated group annotations
 *
 * @group SprykerTest
 * @group Zed
 * @group Development
 * @group Business
 * @group TwigStructure
 * @group TwigTemplateStructureReaderTest
 * Add your own group annotations below this line
 */
class TwigTemplateStructureReaderTest extends Unit
{
    protected const string TEMPLATE_ID = 'template.twig';

    public function testReturnsOneStructurePerTemplateInTheOrderOfTheRequest(): void
    {
        // Arrange
        $twigTemplateStructureCriteriaTransfer = $this->createCriteria([
            (new TwigTemplateSourceTransfer())->setId('first')->setSource('{% block body %}{% endblock %}'),
            (new TwigTemplateSourceTransfer())->setId('second')->setSource('<div></div>'),
        ]);

        // Act
        $twigTemplateStructureCollectionTransfer = $this->createTwigTemplateStructureReader()->getTwigTemplateStructureCollection($twigTemplateStructureCriteriaTransfer);

        // Assert
        $this->assertSame(
            ['first', 'second'],
            array_map(
                static fn (TwigTemplateStructureTransfer $twigTemplateStructureTransfer): string => $twigTemplateStructureTransfer->getIdOrFail(),
                $twigTemplateStructureCollectionTransfer->getTwigTemplateStructures()->getArrayCopy(),
            ),
        );
    }

    public function testReportsLinesAndNestingOfBlocks(): void
    {
        // Act
        $blocks = $this->readBlocks("{% block body %}\n    {% block title 'text' %}\n    {% block note %}\n    {% endblock %}\n{% endblock %}");

        // Assert
        $this->assertSame([1, 5, null], [$blocks['body']->getFirstLine(), $blocks['body']->getLastLine(), $blocks['body']->getEnclosingBlockName()]);
        $this->assertSame([2, 2, 'body'], [$blocks['title']->getFirstLine(), $blocks['title']->getLastLine(), $blocks['title']->getEnclosingBlockName()]);
        $this->assertSame([3, 4, 'body'], [$blocks['note']->getFirstLine(), $blocks['note']->getLastLine(), $blocks['note']->getEnclosingBlockName()]);
    }

    public function testTellsAConditionalParentCallFromAnUnconditionalOne(): void
    {
        // Act
        $blocks = $this->readBlocks('{% block always %}{{ parent() }}{% endblock %}{% block sometimes %}{% if a %}{{ parent() }}{% endif %}{% endblock %}{% block never %}{% endblock %}');

        // Assert
        $this->assertSame([true, false], [$blocks['always']->getIsParentCalled(), $blocks['always']->getIsParentCalledConditionally()]);
        $this->assertSame([false, true], [$blocks['sometimes']->getIsParentCalled(), $blocks['sometimes']->getIsParentCalledConditionally()]);
        $this->assertSame([false, false], [$blocks['never']->getIsParentCalled(), $blocks['never']->getIsParentCalledConditionally()]);
    }

    public function testReadsTheNamesOfBlockFunctionCalls(): void
    {
        // Act
        $blocks = $this->readBlocks("{% block body %}{{ block('title') }}{{ block(name) }}{% endblock %}");

        // Assert
        $this->assertSame(['title', null], $blocks['body']->getCalledBlockNames());
    }

    public function testNamesTheTagThatEmbedsABlockInsideWidgetAndEmbed(): void
    {
        // Act
        $blocks = $this->readBlocks("{% block body %}{% widget 'A' only %}{% block inWidget %}{% endblock %}{% endwidget %}{% embed molecule('b') %}{% block inEmbed %}{% endblock %}{% endembed %}{% endblock %}");

        // Assert
        $this->assertSame(
            [null, 'widget', 'embed'],
            [$blocks['body']->getEmbeddingTagName(), $blocks['inWidget']->getEmbeddingTagName(), $blocks['inEmbed']->getEmbeddingTagName()],
        );
    }

    public function testIgnoresTagsInsideVerbatimAndComments(): void
    {
        // Act
        $blocks = $this->readBlocks('{% verbatim %}{% block hidden %}{% endverbatim %}{# {% block commented %} #}{% block visible %}{% endblock %}');

        // Assert
        $this->assertSame(['visible'], array_keys($blocks));
    }

    public function testReadsTheVariableOfTheShortFormOfABlock(): void
    {
        // Act
        $blocks = $this->readBlocks('{% block body size %}{% block title %}{{ label }}{% endblock %}');

        // Assert
        $this->assertSame(['size'], $blocks['body']->getReadVariableNames());
        $this->assertSame(['label'], $blocks['title']->getReadVariableNames());
    }

    public function testReportsVariableAssignments(): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze("{% set size = 1 %}\n{% block body %}\n    {% set size = size + 1 %}\n{% endblock %}");

        // Assert
        $this->assertSame(
            [['size', 1, 1, null, false], ['size', 3, 3, 'body', true]],
            $this->describeAssignments($twigTemplateStructureTransfer),
        );
    }

    public function testMarksBlocksDeclaredUnderAConditionOrLoop(): void
    {
        // Act
        $blocks = $this->readBlocks('{% block body %}{% if a %}{% block inIf %}{% endblock %}{% endif %}{% for item in items %}{% block inFor %}{% endblock %}{% endfor %}{% block always %}{% endblock %}{% endblock %}');

        // Assert
        $this->assertSame(
            [false, true, true, false],
            [$blocks['body']->getIsDeclaredConditionally(), $blocks['inIf']->getIsDeclaredConditionally(), $blocks['inFor']->getIsDeclaredConditionally(), $blocks['always']->getIsDeclaredConditionally()],
        );
    }

    public function testMarksBlocksInTheFallbackOfAMissingWidgetAsConditional(): void
    {
        // Act
        $blocks = $this->readBlocks("{% block body %}{% widget 'A' only %}{% nowidget %}{% block fallback %}{% endblock %}{% endwidget %}{% endblock %}");

        // Assert
        $this->assertTrue($blocks['fallback']->getIsDeclaredConditionally());
    }

    public function testReportsACapturedAssignmentOverItsLines(): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze("{% block body %}\n{% set label %}\n    {{ label }} text\n{% endset %}\n{% endblock %}");

        // Assert
        $this->assertSame([['label', 2, 4, 'body', true]], $this->describeAssignments($twigTemplateStructureTransfer));
    }

    public function testReportsEveryTargetOfAnAssignmentWithSeveralVariables(): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze('{% set first, second = first, 2 %}');

        // Assert
        $this->assertSame(
            [['first', 1, 1, null, true], ['second', 1, 1, null, false]],
            $this->describeAssignments($twigTemplateStructureTransfer),
        );
    }

    /**
     * @dataProvider getExtendsTags
     */
    public function testResolvesTheExtendedTemplate(string $source, ?string $expectedTemplate, ?string $expectedNamespace): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze($source);

        // Assert
        $this->assertSame(
            [$expectedTemplate, $expectedNamespace],
            [$twigTemplateStructureTransfer->getExtendsTemplate(), $twigTemplateStructureTransfer->getExtendsNamespace()],
        );
    }

    /**
     * @return array<string, array<string|null>>
     */
    public static function getExtendsTags(): array
    {
        return [
            'component function' => ["{% extends molecule('cart', '@SprykerShop:CartPage') %}", '@SprykerShop:CartPage/components/molecules/cart/cart.twig', 'SprykerShop'],
            'path' => ["{% extends '@SprykerShop:CartPage/views/cart/cart.twig' %}", '@SprykerShop:CartPage/views/cart/cart.twig', 'SprykerShop'],
            'atom function' => ["{% extends atom('icon', '@ShopUi:ShopUi') %}", '@ShopUi:ShopUi/components/atoms/icon/icon.twig', 'ShopUi'],
            'organism function' => ["{% extends organism('header', '@SprykerShop:ShopUi') %}", '@SprykerShop:ShopUi/components/organisms/header/header.twig', 'SprykerShop'],
            'view function' => ["{% extends view('cart', '@SprykerShop:CartPage') %}", '@SprykerShop:CartPage/views/cart/cart.twig', 'SprykerShop'],
            'path without at sign' => ["{% extends 'SprykerShop:CartPage/views/cart/cart.twig' %}", 'SprykerShop:CartPage/views/cart/cart.twig', 'SprykerShop'],
            'no namespace' => ["{% extends template('page-layout-main') %}", 'page-layout-main', null],
            'no extends tag' => ['<div></div>', null, null],
        ];
    }

    /**
     * @dataProvider getAssignmentsThatDoNotReadTheirOwnVariable
     */
    public function testDoesNotCountANameThatIsNotAReadOfTheAssignedVariable(string $source): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze($source);

        // Assert
        $this->assertFalse($twigTemplateStructureTransfer->getTwigAssignments()->offsetGet(0)->getIsOwnVariableReadOrFail());
    }

    /**
     * @return array<string, array<string>>
     */
    public static function getAssignmentsThatDoNotReadTheirOwnVariable(): array
    {
        return [
            'property of another variable' => ['{% set size = other.size %}'],
            'filter of the same name' => ['{% set size = items|size %}'],
            'function of the same name' => ['{% set size = size() %}'],
            'hash key of the same name' => ['{% set size = {size: 1} %}'],
            'loop variable of the same name' => ['{% set size %}{% for size in sizes %}{% endfor %}{% endset %}'],
        ];
    }

    public function testEndsACapturedAssignmentAtItsOwnEndsetWhenAnotherCaptureIsNestedInIt(): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze("{% set outer %}\n{% set inner %}x{% endset %}\n{{ outer }}\n{% endset %}");

        // Assert
        $this->assertSame(
            [['outer', 1, 4, null, true], ['inner', 2, 2, null, false]],
            $this->describeAssignments($twigTemplateStructureTransfer),
        );
    }

    public function testDoesNotReportAnAssignmentInsideAnEmbedOrWidgetAsAnAssignmentOfTheTemplate(): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze("{% embed molecule('a') %}{% set size = 1 %}{% endembed %}{% widget 'B' %}{% set size = 2 %}{% endwidget %}");

        // Assert
        $this->assertCount(0, $twigTemplateStructureTransfer->getTwigAssignments());
    }

    public function testMarksAParentCallBehindAConditionalOperatorAsConditional(): void
    {
        // Act
        $blocks = $this->readBlocks("{% block ternary %}{{ isShown ? parent() : '' }}{% endblock %}{% block coalescing %}{{ title ?? parent() }}{% endblock %}");

        // Assert
        $this->assertSame([false, true], [$blocks['ternary']->getIsParentCalled(), $blocks['ternary']->getIsParentCalledConditionally()]);
        $this->assertSame([false, true], [$blocks['coalescing']->getIsParentCalled(), $blocks['coalescing']->getIsParentCalledConditionally()]);
    }

    public function testCountsAParentCallForTheInnermostBlockOnly(): void
    {
        // Act
        $blocks = $this->readBlocks('{% block outer %}{% block inner %}{{ parent() }}{% endblock %}{% endblock %}');

        // Assert
        $this->assertSame([false, true], [$blocks['outer']->getIsParentCalled(), $blocks['inner']->getIsParentCalled()]);
    }

    /**
     * @dataProvider getBrokenTemplates
     */
    public function testNamesTheTemplateWhoseSyntaxIsBroken(string $source): void
    {
        // Act
        $twigTemplateStructureTransfer = $this->analyze($source);

        // Assert
        $this->assertCount(0, $twigTemplateStructureTransfer->getTwigBlocks());
        $this->assertStringContainsString(sprintf('Template "%s" cannot be tokenised', static::TEMPLATE_ID), (string)$twigTemplateStructureTransfer->getError());
    }

    /**
     * @return array<string, array<string>>
     */
    public static function getBrokenTemplates(): array
    {
        return [
            'unclosed block' => ['{% block body %}'],
            'stray endblock' => ['{% endblock %}'],
            'stray endif' => ['{% endif %}'],
            'stray endembed' => ['{% endembed %}'],
            'nowidget without a widget' => ['{% nowidget %}'],
            'stray endwidget' => ['{% endwidget %}'],
            'unclosed bracket' => ['{{ [ }}'],
        ];
    }

    public function testNamesTheTemplateThatHasNoSource(): void
    {
        // Arrange
        $twigTemplateStructureCriteriaTransfer = $this->createCriteria([(new TwigTemplateSourceTransfer())->setId(static::TEMPLATE_ID)]);

        // Act
        $twigTemplateStructureCollectionTransfer = $this->createTwigTemplateStructureReader()->getTwigTemplateStructureCollection($twigTemplateStructureCriteriaTransfer);

        // Assert
        $this->assertMatchesRegularExpression(
            '/Template "template\.twig" has no string "source"/',
            (string)$twigTemplateStructureCollectionTransfer->getTwigTemplateStructures()->offsetGet(0)->getError(),
        );
    }

    /**
     * @param list<\Generated\Shared\Transfer\TwigTemplateSourceTransfer> $twigTemplateSourceTransfers
     */
    protected function createCriteria(array $twigTemplateSourceTransfers): TwigTemplateStructureCriteriaTransfer
    {
        $twigTemplateStructureConditionsTransfer = new TwigTemplateStructureConditionsTransfer();

        foreach ($twigTemplateSourceTransfers as $twigTemplateSourceTransfer) {
            $twigTemplateStructureConditionsTransfer->addTwigTemplateSource($twigTemplateSourceTransfer);
        }

        return (new TwigTemplateStructureCriteriaTransfer())->setTwigTemplateStructureConditions($twigTemplateStructureConditionsTransfer);
    }

    protected function analyze(string $source): TwigTemplateStructureTransfer
    {
        $twigTemplateStructureCriteriaTransfer = $this->createCriteria([(new TwigTemplateSourceTransfer())->setId(static::TEMPLATE_ID)->setSource($source)]);

        return $this->createTwigTemplateStructureReader()
            ->getTwigTemplateStructureCollection($twigTemplateStructureCriteriaTransfer)
            ->getTwigTemplateStructures()
            ->offsetGet(0);
    }

    /**
     * @return array<string, \Generated\Shared\Transfer\TwigBlockTransfer>
     */
    protected function readBlocks(string $source): array
    {
        $twigTemplateStructureTransfer = $this->analyze($source);
        $this->assertNull($twigTemplateStructureTransfer->getError());

        $blocks = [];

        foreach ($twigTemplateStructureTransfer->getTwigBlocks() as $twigBlockTransfer) {
            $blocks[$twigBlockTransfer->getNameOrFail()] = $twigBlockTransfer;
        }

        return $blocks;
    }

    /**
     * @return list<array{string, int, int, string|null, bool}>
     */
    protected function describeAssignments(TwigTemplateStructureTransfer $twigTemplateStructureTransfer): array
    {
        return array_map(
            static fn (TwigAssignmentTransfer $twigAssignmentTransfer): array => [
                $twigAssignmentTransfer->getVariableNameOrFail(),
                $twigAssignmentTransfer->getFirstLineOrFail(),
                $twigAssignmentTransfer->getLastLineOrFail(),
                $twigAssignmentTransfer->getEnclosingBlockName(),
                $twigAssignmentTransfer->getIsOwnVariableReadOrFail(),
            ],
            $twigTemplateStructureTransfer->getTwigAssignments()->getArrayCopy(),
        );
    }

    protected function createTwigTemplateStructureReader(): TwigTemplateStructureReaderInterface
    {
        return (new DevelopmentBusinessFactory())->createTwigTemplateStructureReader();
    }
}
