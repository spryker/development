<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Scanner;

use Twig\Error\SyntaxError;
use Twig\Source;

class TwigStructuralTagScopeUpdater implements TwigStructuralTagScopeUpdaterInterface
{
    protected const string TAG_EMBED = 'embed';

    protected const string TAG_END_EMBED = 'endembed';

    protected const string TAG_WIDGET = 'widget';

    protected const string TAG_NO_WIDGET = 'nowidget';

    protected const string TAG_END_WIDGET = 'endwidget';

    /**
     * @var list<string>
     */
    protected const array CONDITIONAL_TAGS = ['if', 'for'];

    /**
     * @var list<string>
     */
    protected const array CONDITIONAL_END_TAGS = ['endif', 'endfor'];

    /**
     * @throws \Twig\Error\SyntaxError
     */
    public function updateScopes(TwigScopeStack $stack, Source $source, string $tagName, int $line): void
    {
        if ($tagName === static::TAG_EMBED || $tagName === static::TAG_WIDGET) {
            $stack->push(new TwigScope(TwigScope::KIND_EMBED, $tagName, $line, null));

            return;
        }

        if ($tagName === static::TAG_NO_WIDGET) {
            $this->openWidgetFallback($stack, $source, $line);

            return;
        }

        if ($tagName === static::TAG_END_WIDGET) {
            $this->closeWidget($stack, $source, $line);

            return;
        }

        if (in_array($tagName, static::CONDITIONAL_TAGS, true)) {
            $stack->push(new TwigScope(TwigScope::KIND_CONDITIONAL, $tagName, $line, null));

            return;
        }

        $closedKind = $this->resolveClosedKind($tagName);

        if ($closedKind !== null && $stack->popKind($closedKind) === null) {
            throw new SyntaxError(sprintf('Unexpected "%s" at line %d: it does not close the innermost open tag.', $tagName, $line), $line, $source);
        }
    }

    protected function openWidgetFallback(TwigScopeStack $stack, Source $source, int $line): void
    {
        if ($stack->popKind(TwigScope::KIND_EMBED) === null) {
            throw new SyntaxError(sprintf('Unexpected "%s" at line %d: it does not close the innermost open tag.', static::TAG_NO_WIDGET, $line), $line, $source);
        }

        $stack->push(new TwigScope(TwigScope::KIND_CONDITIONAL, static::TAG_NO_WIDGET, $line, null));
    }

    protected function closeWidget(TwigScopeStack $stack, Source $source, int $line): void
    {
        $scope = $stack->popKind(TwigScope::KIND_EMBED) ?? $stack->popKind(TwigScope::KIND_CONDITIONAL);

        if ($scope === null) {
            throw new SyntaxError(sprintf('Unexpected "%s" at line %d: it does not close the innermost open tag.', static::TAG_END_WIDGET, $line), $line, $source);
        }
    }

    protected function resolveClosedKind(string $tagName): ?string
    {
        if ($tagName === static::TAG_END_EMBED) {
            return TwigScope::KIND_EMBED;
        }

        return in_array($tagName, static::CONDITIONAL_END_TAGS, true) ? TwigScope::KIND_CONDITIONAL : null;
    }
}
