<?php

/**
 * Copyright © 2016-present Spryker Systems GmbH. All rights reserved.
 * Use of this software requires acceptance of the Evaluation License Agreement. See LICENSE file.
 */

namespace Spryker\Zed\Development\Communication\Reader;

use Generated\Shared\Transfer\TwigTemplateSourceTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureConditionsTransfer;
use Generated\Shared\Transfer\TwigTemplateStructureCriteriaTransfer;
use JsonException;
use Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException;

class TwigStructureRequestReader implements TwigStructureRequestReaderInterface
{
    protected const string KEY_SCHEMA_VERSION = 'schemaVersion';

    protected const string KEY_TEMPLATES = 'templates';

    protected const string KEY_ID = 'id';

    protected const string KEY_SOURCE = 'source';

    protected const string REQUEST_SHAPE = '{"schemaVersion": %d, "templates": [{"id": "<opaque id>", "source": "<twig source>"}]}';

    public function __construct(protected int $schemaVersion)
    {
    }

    public function read($stream): TwigTemplateStructureCriteriaTransfer
    {
        $request = $this->decode($stream);

        $this->assertSchemaVersion($request);

        return (new TwigTemplateStructureCriteriaTransfer())
            ->setTwigTemplateStructureConditions($this->readConditions($request));
    }

    /**
     * @param resource $stream
     *
     * @throws \Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException
     *
     * @return array<string, mixed>
     */
    protected function decode($stream): array
    {
        $content = stream_get_contents($stream);

        if ($content === false) {
            throw new InvalidTwigStructureRequestException(sprintf(
                'The standard input cannot be read. Pipe one JSON document of the shape %s into the command.',
                $this->describeRequestShape(),
            ));
        }

        if (trim($content) === '') {
            throw new InvalidTwigStructureRequestException(sprintf(
                'The standard input is empty. Send one JSON document of the shape %s on the standard input.',
                $this->describeRequestShape(),
            ));
        }

        try {
            $request = json_decode($content, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException $exception) {
            throw new InvalidTwigStructureRequestException(sprintf(
                'The standard input is not valid JSON: %s. Send one JSON document of the shape %s on the standard input.',
                $exception->getMessage(),
                $this->describeRequestShape(),
            ));
        }

        if (!is_array($request) || ($request !== [] && array_is_list($request))) {
            throw new InvalidTwigStructureRequestException(sprintf(
                'The standard input is valid JSON but not a JSON object. Send one JSON document of the shape %s on the standard input.',
                $this->describeRequestShape(),
            ));
        }

        return $request;
    }

    /**
     * @param array<string, mixed> $request
     *
     * @throws \Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException
     */
    protected function assertSchemaVersion(array $request): void
    {
        if (($request[static::KEY_SCHEMA_VERSION] ?? null) === $this->schemaVersion) {
            return;
        }

        throw new InvalidTwigStructureRequestException(sprintf(
            'The request on the standard input has %s, but this command reads %s %d. Send "%s": %d, or update the caller so that it speaks the same schema version as the installed Development module.',
            array_key_exists(static::KEY_SCHEMA_VERSION, $request) ? static::KEY_SCHEMA_VERSION . ' ' . json_encode($request[static::KEY_SCHEMA_VERSION]) : 'no ' . static::KEY_SCHEMA_VERSION,
            static::KEY_SCHEMA_VERSION,
            $this->schemaVersion,
            static::KEY_SCHEMA_VERSION,
            $this->schemaVersion,
        ));
    }

    /**
     * @param array<string, mixed> $request
     *
     * @throws \Spryker\Zed\Development\Communication\Exception\InvalidTwigStructureRequestException
     */
    protected function readConditions(array $request): TwigTemplateStructureConditionsTransfer
    {
        $templates = $request[static::KEY_TEMPLATES] ?? null;

        if (!is_array($templates) || !array_is_list($templates)) {
            throw new InvalidTwigStructureRequestException(sprintf(
                'The request on the standard input has no usable "%s": the key %s. Add a "%s" array of {"%s": ..., "%s": ...} objects to the request.',
                static::KEY_TEMPLATES,
                $templates === null ? 'is missing' : 'is not an array',
                static::KEY_TEMPLATES,
                static::KEY_ID,
                static::KEY_SOURCE,
            ));
        }

        $twigTemplateStructureConditionsTransfer = new TwigTemplateStructureConditionsTransfer();

        foreach ($templates as $index => $template) {
            if (!is_array($template) || !isset($template[static::KEY_ID]) || !is_string($template[static::KEY_ID])) {
                throw new InvalidTwigStructureRequestException(sprintf(
                    'The entry at index %d of "%s" has no string "%s". Give every template an "%s" of its own; the response repeats it so that the caller can match results.',
                    $index,
                    static::KEY_TEMPLATES,
                    static::KEY_ID,
                    static::KEY_ID,
                ));
            }

            $source = $template[static::KEY_SOURCE] ?? null;

            $twigTemplateStructureConditionsTransfer->addTwigTemplateSource(
                (new TwigTemplateSourceTransfer())
                    ->setId($template[static::KEY_ID])
                    ->setSource(is_string($source) ? $source : null),
            );
        }

        return $twigTemplateStructureConditionsTransfer;
    }

    protected function describeRequestShape(): string
    {
        return sprintf(static::REQUEST_SHAPE, $this->schemaVersion);
    }
}
