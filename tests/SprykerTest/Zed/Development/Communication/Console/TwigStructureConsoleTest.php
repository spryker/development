<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace SprykerTest\Zed\Development\Communication\Console;

use Codeception\Test\Unit;
use Spryker\Zed\Development\Communication\Console\TwigStructureConsole;
use Symfony\Component\Console\Tester\CommandTester;

/**
 * Auto-generated group annotations
 *
 * @group SprykerTest
 * @group Zed
 * @group Development
 * @group Communication
 * @group Console
 * @group TwigStructureConsoleTest
 * Add your own group annotations below this line
 */
class TwigStructureConsoleTest extends Unit
{
    protected const string SHARED_FIXTURE_DIRECTORY = 'TwigStructureConsole';

    protected const string REQUEST_FIXTURE = 'request.json';

    protected const string RESPONSE_FIXTURE = 'response.json';

    /**
     * @var \SprykerTest\Zed\Development\DevelopmentCommunicationTester
     */
    protected $tester;

    public function testAnswersTheSharedRequestWithTheSharedResponseThatTheReportReads(): void
    {
        // Arrange
        $commandTester = $this->createCommandTester();
        $commandTester->setInputs([$this->readSharedFixture(static::REQUEST_FIXTURE)]);

        // Act
        $exitCode = $commandTester->execute([], ['capture_stderr_separately' => true]);

        // Assert
        $this->assertSame(TwigStructureConsole::CODE_SUCCESS, $exitCode);
        $this->assertSame(
            json_decode($this->readSharedFixture(static::RESPONSE_FIXTURE), true, flags: JSON_THROW_ON_ERROR),
            json_decode($commandTester->getDisplay(), true, flags: JSON_THROW_ON_ERROR),
        );
    }

    public function testNamesTheTagThatEmbedsABlockAsItsScope(): void
    {
        // Arrange
        $commandTester = $this->createCommandTester();
        $commandTester->setInputs(['{"schemaVersion": 1, "templates": [{"id": "page", "source": "{% embed molecule(\'b\') %}{% block inEmbed %}{% endblock %}{% endembed %}"}]}']);

        // Act
        $commandTester->execute([], ['capture_stderr_separately' => true]);

        // Assert
        $block = json_decode($commandTester->getDisplay(), true, flags: JSON_THROW_ON_ERROR)['templates'][0]['blocks'][0];
        $this->assertSame(['inEmbed', 'embed', true], [$block['name'], $block['scope'], $block['embedded']]);
    }

    public function testFailsWithAnErrorThatNamesTheCommandWhenTheRequestIsInvalid(): void
    {
        // Arrange
        $commandTester = $this->createCommandTester();
        $commandTester->setInputs(['{"schemaVersion": 2, "templates": []}']);

        // Act
        $exitCode = $commandTester->execute([], ['capture_stderr_separately' => true]);

        // Assert
        $this->assertSame(TwigStructureConsole::CODE_ERROR, $exitCode);
        $this->assertSame('', $commandTester->getDisplay());
        $this->assertStringContainsString(TwigStructureConsole::COMMAND_NAME . ' failed.', $commandTester->getErrorOutput());
        $this->assertStringContainsString('schemaVersion 2', $commandTester->getErrorOutput());
    }

    protected function readSharedFixture(string $fileName): string
    {
        return (string)file_get_contents(codecept_data_dir(sprintf('%s/%s', static::SHARED_FIXTURE_DIRECTORY, $fileName)));
    }

    protected function createCommandTester(): CommandTester
    {
        return new CommandTester(new TwigStructureConsole());
    }
}
