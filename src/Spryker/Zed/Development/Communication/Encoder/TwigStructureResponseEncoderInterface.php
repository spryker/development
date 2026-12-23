<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Communication\Encoder;

use Generated\Shared\Transfer\TwigTemplateStructureCollectionTransfer;

interface TwigStructureResponseEncoderInterface
{
    public function encode(TwigTemplateStructureCollectionTransfer $twigTemplateStructureCollectionTransfer): string;
}
