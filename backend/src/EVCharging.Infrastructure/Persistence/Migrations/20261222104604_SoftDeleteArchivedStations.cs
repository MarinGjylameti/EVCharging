using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EVCharging.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SoftDeleteArchivedStations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_charging_stations_code",
                table: "charging_stations");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "deleted_at",
                table: "charging_stations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_charging_stations_code",
                table: "charging_stations",
                column: "code",
                unique: true,
                filter: "deleted_at IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_charging_stations_code",
                table: "charging_stations");

            migrationBuilder.DropColumn(
                name: "deleted_at",
                table: "charging_stations");

            migrationBuilder.CreateIndex(
                name: "IX_charging_stations_code",
                table: "charging_stations",
                column: "code",
                unique: true);
        }
    }
}
