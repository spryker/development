export const mapWithConcurrency = async <Item, Result>(
    items: readonly Item[],
    concurrency: number,
    mapper: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> => {
    const results: Result[] = new Array(items.length);
    let nextIndex = 0;

    const work = async (): Promise<void> => {
        while (nextIndex < items.length) {
            const index = nextIndex++;
            results[index] = await mapper(items[index], index);
        }
    };

    await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, work));

    return results;
};
