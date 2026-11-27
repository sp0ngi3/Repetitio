using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Repetitio.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddWikiGolden : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CompletedRounds",
                table: "WikiStudyProgress",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<bool>(
                name: "IsGolden",
                table: "WikiPages",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            // The old progress row records the most recent completion, without a round count.
            migrationBuilder.Sql("UPDATE WikiStudyProgress SET CompletedRounds = 1 WHERE LastCompletedAt IS NOT NULL;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CompletedRounds",
                table: "WikiStudyProgress");

            migrationBuilder.DropColumn(
                name: "IsGolden",
                table: "WikiPages");
        }
    }
}
