# Machine Learning Fundamentals and Supervised Algorithms

Machine learning enables software systems to learn statistical patterns from historical data rather than relying on explicitly hardcoded rules. Modern workflows divide tasks into supervised learning, unsupervised learning, and reinforcement learning.

## Supervised Learning
In supervised learning, models train on labeled pairs (X, y). Regression algorithms such as Linear Regression, Ridge, and Gradient Boosted Trees predict continuous numerical outputs. Classification algorithms including Logistic Regression, Support Vector Machines (SVM), Random Forests, and k-Nearest Neighbors assign discrete class labels.

### Model Evaluation Metrics
Selecting the right metric prevents misleading conclusions on imbalanced datasets:
- Precision measures how many predicted positive samples are actually positive.
- Recall measures how many true positives were successfully retrieved.
- F1-Score represents the harmonic mean of Precision and Recall.
- ROC-AUC evaluates ranking quality across probability thresholds.

## Unsupervised Learning & Clustering
Unsupervised algorithms discover hidden structure without labeled targets. K-Means clustering partitions vectors into k clusters by minimizing within-cluster squared Euclidean distance (inertia). Evaluating clustering quality uses metrics such as the Silhouette Score, which compares intra-cluster cohesion against nearest-cluster separation, ranging from -1 to +1.

## Overfitting and Regularization
Overfitting occurs when a model memorizes training noise and fails to generalize to unseen validation splits. Standard mitigations include k-fold cross-validation, L1/L2 weight regularization, early stopping, and feature selection.
