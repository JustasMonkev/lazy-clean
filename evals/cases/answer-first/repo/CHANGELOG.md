# Changelog

## Unreleased (2.5)

- Customers, products, prices and stock read and write in batches.
- Orders read in batches.
- The read-back after each stock and customer write is gone. Batch writes
  already say which rows were refused.

## 2.4

- Orders on payment hold are no longer sent to the ERP.
- Refused rows are listed in the nightly report with the ERP's reason.

## 2.3

- Stock job added.
