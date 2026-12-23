<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Business\TwigStructure\Reader;

interface TwigExtendsTagReaderInterface
{
    /**
     * @throws \Twig\Error\SyntaxError
     *
     * @return list<\Twig\Token>
     */
    public function readTokens(string $twigSource, string $templateName): array;
}
