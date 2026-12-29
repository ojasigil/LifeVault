# Database Management Systems (DBMS) Exam Study Guide

## Relational Model and Normalization
Relational databases organize records into tables (relations) with primary keys, foreign keys, and referential integrity constraints.
- First Normal Form (1NF): Atomic column values, no repeating groups.
- Second Normal Form (2NF): In 1NF and every non-key attribute is fully functionally dependent on the entire primary key.
- Third Normal Form (3NF): In 2NF with no transitive dependencies between non-key attributes.
- Boyce-Codd Normal Form (BCNF): Every non-trivial functional dependency X -> Y has X as a superkey.

## Transactions and ACID Properties
A database transaction must guarantee four properties:
1. Atomicity: All operations succeed together or roll back cleanly via write-ahead logging (WAL).
2. Consistency: Transitions leave integrity constraints intact.
3. Isolation: Concurrent transactions do not corrupt intermediate reads (controlled via MVCC or two-phase locking).
4. Durability: Committed state survives power loss.

## Indexing & Query Optimization
B+ Trees speed up equality and range lookups from O(N) table scans to O(log N) disk seeks. Hash indexes offer O(1) exact equality lookups but cannot accelerate range predicates. For vector similarity workloads over high-dimensional embeddings, specialized Approximate Nearest Neighbor (ANN) structures such as HNSW (Hierarchical Navigable Small World) graphs are used alongside relational metadata stores like SQLite or PostgreSQL.
