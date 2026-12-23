<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace SprykerTest\Zed\Development\Communication\Reader;

use Codeception\Test\Unit;
use Generated\Shared\Transfer\TwigTemplateStructureCriteriaTransfer;
use Spryker\Zed\Development\Communication\DevelopmentCommunicationFactory;
use Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException;

/**
 * Auto-generated group annotations
 *
 * @group SprykerTest
 * @group Zed
 * @group Development
 * @group Communication
 * @group Reader
 * @group TwigStructureRequestReaderTest
 * Add your own group annotations below this line
 */
class TwigStructureRequestReaderTest extends Unit
{
    public function testReadsTheIdAndSourceOfEveryTemplate(): void
    {
        // Act
        $twigTemplateStructureCriteriaTransfer = $this->read('{"schemaVersion": 1, "templates": [{"id": "cart", "source": "{% block body %}{% endblock %}"}, {"id": "empty", "source": 5}]}');

        // Assert
        $twigTemplateSourceTransfers = $twigTemplateStructureCriteriaTransfer->getTwigTemplateStructureConditionsOrFail()->getTwigTemplateSources();
        $this->assertSame(
            [['cart', '{% block body %}{% endblock %}'], ['empty', null]],
            [
                [$twigTemplateSourceTransfers->offsetGet(0)->getId(), $twigTemplateSourceTransfers->offsetGet(0)->getSource()],
                [$twigTemplateSourceTransfers->offsetGet(1)->getId(), $twigTemplateSourceTransfers->offsetGet(1)->getSource()],
            ],
        );
    }

    /**
     * @dataProvider getInvalidRequests
     */
    public function testRefusesAnInvalidRequestAndSaysWhatToSend(string $request, string $expectedReason): void
    {
        // Assert
        $this->expectException(InvalidTwigStructureRequestException::class);
        $this->expectExceptionMessageMatches($expectedReason);

        // Act
        $this->read($request);
    }

    /**
     * @return array<string, array<string>>
     */
    public static function getInvalidRequests(): array
    {
        return [
            'empty input' => ['  ', '/The standard input is empty\. Send one JSON document/'],
            'invalid JSON' => ['{"schemaVersion": 1,', '/The standard input is not valid JSON: .+\. Send one JSON document/'],
            'JSON list' => ['[1, 2]', '/is valid JSON but not a JSON object/'],
            'other schema version' => ['{"schemaVersion": 2, "templates": []}', '/has schemaVersion 2, but this command reads schemaVersion 1\. Send "schemaVersion": 1/'],
            'no schema version' => ['{"templates": []}', '/has no schemaVersion, but this command reads schemaVersion 1/'],
            'no templates' => ['{"schemaVersion": 1}', '/no usable "templates": the key is missing\. Add a "templates" array/'],
            'templates not a list' => ['{"schemaVersion": 1, "templates": {"a": 1}}', '/no usable "templates": the key is not an array/'],
            'template without id' => ['{"schemaVersion": 1, "templates": [{"id": "cart", "source": ""}, {"source": ""}]}', '/The entry at index 1 of "templates" has no string "id"/'],
        ];
    }

    protected function read(string $request): TwigTemplateStructureCriteriaTransfer
    {
        $stream = fopen('php://memory', 'r+');
        $this->assertIsResource($stream);
        fwrite($stream, $request);
        rewind($stream);

        return (new DevelopmentCommunicationFactory())->createTwigStructureRequestReader()->read($stream);
    }
}
