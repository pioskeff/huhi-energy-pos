-- Add the confirmed SKUs with zero starting stock and unset selling prices.
INSERT INTO "GasProduct" ("id", "brandId", "sizeKg", "refillPrice", "outrightPrice", "updatedAt")
SELECT 'sku50-' || brand."id", brand."id", 50, 0, 0, CURRENT_TIMESTAMP
FROM "GasBrand" AS brand
WHERE lower(replace(trim(brand."name"), ' ', '')) IN ('progas', 'seagas')
  AND NOT EXISTS (
    SELECT 1 FROM "GasProduct" AS product
    WHERE product."brandId" = brand."id" AND product."sizeKg" = 50
  );
