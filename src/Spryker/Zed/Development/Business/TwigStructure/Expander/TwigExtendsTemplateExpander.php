<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Expander;

use Generated\Shared\Transfer\TwigTemplateStructureTransfer;
use Spryker\Zed\Development\Business\TwigStructure\Reader\TwigExtendsTagReaderInterface;
use Twig\Token;

class TwigExtendsTemplateExpander implements TwigExtendsTemplateExpanderInterface
{
    protected const string NAMESPACE_PATTERN = '/^@?([A-Za-z][A-Za-z0-9_]*):/';

    protected const string TEMPLATE_PATH_FORMAT = '%s/%s/%s/%s.twig';

    /**
     * @var array<string, string>
     */
    protected const array FUNCTION_DIRECTORIES = [
        'atom' => 'components/atoms',
        'molecule' => 'components/molecules',
        'organism' => 'components/organisms',
        'template' => 'templates',
        'view' => 'views',
    ];

    public function __construct(protected TwigExtendsTagReaderInterface $twigExtendsTagReader)
    {
    }

    public function expand(TwigTemplateStructureTransfer $twigTemplateStructureTransfer, string $twigSource): TwigTemplateStructureTransfer
    {
        $tokens = $this->twigExtendsTagReader->readTokens($twigSource, $twigTemplateStructureTransfer->getIdOrFail());
        $literals = $this->collectStringLiterals($tokens);

        foreach ($literals as $literal) {
            if (preg_match(static::NAMESPACE_PATTERN, $literal, $matches) === 1) {
                return $twigTemplateStructureTransfer
                    ->setExtendsTemplate($this->resolveFunctionTemplate($tokens) ?? $literal)
                    ->setExtendsNamespace($matches[1]);
            }
        }

        return $twigTemplateStructureTransfer->setExtendsTemplate($literals[0] ?? null);
    }

    /**
     * @param list<\Twig\Token> $tokens
     *
     * @return list<string>
     */
    protected function collectStringLiterals(array $tokens): array
    {
        $literals = [];

        foreach ($tokens as $token) {
            if ($token->test(Token::STRING_TYPE)) {
                $literals[] = (string)$token->getValue();
            }
        }

        return $literals;
    }

    /**
     * @param list<\Twig\Token> $tokens
     */
    protected function resolveFunctionTemplate(array $tokens): ?string
    {
        if (
            count($tokens) !== 6
            || !$tokens[0]->test(Token::NAME_TYPE)
            || !isset(static::FUNCTION_DIRECTORIES[$tokens[0]->getValue()])
            || !$this->isSymbol($tokens[1], '(')
            || !$tokens[2]->test(Token::STRING_TYPE)
            || !$this->isSymbol($tokens[3], ',')
            || !$tokens[4]->test(Token::STRING_TYPE)
            || !$this->isSymbol($tokens[5], ')')
        ) {
            return null;
        }

        $name = (string)$tokens[2]->getValue();

        return sprintf(
            static::TEMPLATE_PATH_FORMAT,
            (string)$tokens[4]->getValue(),
            static::FUNCTION_DIRECTORIES[$tokens[0]->getValue()],
            $name,
            $name,
        );
    }

    protected function isSymbol(Token $token, string $symbol): bool
    {
        return !$token->test(Token::STRING_TYPE) && $token->getValue() === $symbol;
    }
}
