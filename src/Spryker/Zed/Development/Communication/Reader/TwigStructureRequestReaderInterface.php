<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Communication\Reader;

use Generated\Shared\Transfer\TwigTemplateStructureCriteriaTransfer;

interface TwigStructureRequestReaderInterface
{
    /**
     * @param resource $stream
     *
     * @throws \Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException
     */
    public function read($stream): TwigTemplateStructureCriteriaTransfer;
}
