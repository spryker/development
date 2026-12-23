<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Communication\Console;

use Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException;
use Spryker\Zed\Kernel\Communication\Console\Console;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\StreamableInputInterface;
use Symfony\Component\Console\Output\ConsoleOutputInterface;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * @method \Spryker\Zed\Development\Business\DevelopmentBusinessFactory getBusinessFactory()
 * @method \Spryker\Zed\Development\Communication\DevelopmentCommunicationFactory getFactory()
 */
class TwigStructureConsole extends Console
{
    public const string COMMAND_NAME = 'dev:frontend-overrides:twig-structure';

    public const int SCHEMA_VERSION = 1;

    protected const string STANDARD_INPUT = 'php://stdin';

    protected function configure(): void
    {
        parent::configure();

        $this
            ->setName(static::COMMAND_NAME)
            ->setDescription('Reads the block structure of the Twig templates sent as JSON on the standard input and prints it as JSON. Used by vendor/bin/frontend-overrides.');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        try {
            $twigTemplateStructureCriteriaTransfer = $this->getFactory()
                ->createTwigStructureRequestReader()
                ->read($this->openRequestStream($input));
        } catch (InvalidTwigStructureRequestException $exception) {
            $this->getErrorOutput($output)->writeln(sprintf('%s failed. %s', static::COMMAND_NAME, $exception->getMessage()), OutputInterface::OUTPUT_RAW);

            return static::CODE_ERROR;
        }

        $twigTemplateStructureCollectionTransfer = $this->getBusinessFactory()
            ->createTwigTemplateStructureReader()
            ->getTwigTemplateStructureCollection($twigTemplateStructureCriteriaTransfer);

        $output->writeln(
            $this->getFactory()->createTwigStructureResponseEncoder()->encode($twigTemplateStructureCollectionTransfer),
            OutputInterface::OUTPUT_RAW,
        );

        return static::CODE_SUCCESS;
    }

    /**
     * @throws \Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException
     *
     * @return resource
     */
    protected function openRequestStream(InputInterface $input)
    {
        if ($input instanceof StreamableInputInterface && $input->getStream() !== null) {
            return $input->getStream();
        }

        $stream = fopen(static::STANDARD_INPUT, 'r');

        if ($stream === false) {
            throw new InvalidTwigStructureRequestException(sprintf('%s cannot be opened. Run the command in a shell that passes its standard input.', static::STANDARD_INPUT));
        }

        return $stream;
    }

    protected function getErrorOutput(OutputInterface $output): OutputInterface
    {
        return $output instanceof ConsoleOutputInterface ? $output->getErrorOutput() : $output;
    }
}
