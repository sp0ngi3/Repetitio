using Repetitio.Application.Basics.Exercises;

namespace Repetitio.Application.Basics;

/// <summary>
/// Provides the hardcoded Basics exercise catalog for the MVP.
/// </summary>
public static class BasicExerciseCatalog
{
    /// <summary>
    /// Gets all built-in Basics exercises.
    /// </summary>
    /// <returns>The built-in exercise definitions.</returns>
    public static IReadOnlyCollection<BasicExerciseResponse> GetAll()
    {
        return Exercises;
    }

    /// <summary>
    /// Gets a built-in Basics exercise by slug.
    /// </summary>
    /// <param name="slug">The exercise slug.</param>
    /// <returns>The matching exercise when found; otherwise, <see langword="null"/>.</returns>
    public static BasicExerciseResponse? GetBySlug(string slug)
    {
        return Exercises.Concat(RetiredExercises)
            .FirstOrDefault(exercise => exercise.Slug.Equals(slug, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// Gets the registered built-in exercise list.
    /// </summary>
    private static readonly BasicExerciseResponse[] Exercises =
    [
        ArrayTechniqueExercises.KadaneMaximumSubarray,
        ArrayTechniqueExercises.ContainsDuplicateII,
        ArrayTechniqueExercises.ValidPalindrome,
        ArrayTechniqueExercises.BuildPrefixSums,
        MatrixExercises.ReadAndUpdate,
        MatrixExercises.RowAndColumnSums,
        MatrixExercises.SwapRowsAndColumns,
        MatrixExercises.StaircaseSearch,
        ReverseLinkedListExercise.Definition,
        LinkedListTechniqueExercises.LinkedListInsertAtHead,
        LinkedListTechniqueExercises.LinkedListInsertAtEnd,
        LinkedListTechniqueExercises.LinkedListInsertAtIndex,
        LinkedListTechniqueExercises.LinkedListGet,
        LinkedListTechniqueExercises.DetectLinkedListCycle,
        RecursionExercises.Factorial,
        RecursionExercises.Fibonacci,
        SortingExercises.InsertionSort,
        SortingExercises.MergeSort,
        SortingExercises.QuickSort,
        SortingExercises.BucketSort,
        BinarySearchExercises.SearchSortedArray,
        BinarySearchExercises.SearchBinarySearchTreeNode,
        BinarySearchExercises.InsertBinarySearchTreeNode,
        BinarySearchExercises.MinBinarySearchTreeNode,
        BinarySearchExercises.RemoveBinarySearchTreeNode,
        BinaryTreeTraversalExercises.InOrderTraversal,
        BinaryTreeTraversalExercises.PreOrderTraversal,
        BinaryTreeTraversalExercises.PostOrderTraversal,
        BinaryTreeTraversalExercises.BreadthFirstSearchTraversal
    ];

    // Keep the original slugs and definitions available for existing practice records.
    private static readonly BasicExerciseResponse[] RetiredExercises =
    [
        ArrayTechniqueExercises.MaximumWindowSum,
        ArrayTechniqueExercises.MoveZeroes,
        ArrayTechniqueExercises.RangeSumQueries,
        SortingExercises.RadixSort
    ];
}
